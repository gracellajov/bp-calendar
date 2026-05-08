"use client";

import Papa from "papaparse";
import { useEffect, useMemo, useState } from "react";

type Meeting = {
  group_id: string;
  date: Date;
  day: string;
  start: Date;
  end: Date;
  agent_id: string;
  task_id: string;
  expected_amount: number | null;
  received_amount: number | null;
};

type CsvRow = {
  group_id: string;
  group_task_present_count: string;
  group_task_absent_count: string;
  group_task_scheduled_meeting_date: string;
  group_task_scheduled_day_name: string;
  group_task_scheduled_day_of_week: string;
  group_task_time_start: string;
  group_task_time_end: string;
  group_task_expected_installment_amount: string;
  group_task_received_installment_amount: string;
  task_id: string;
  agent_id: string;
  _etl_at: string;
};

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const START_HOUR = 7;
const END_HOUR = 18;
const HOUR_HEIGHT = 60;
const idrFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

function getMonday(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function formatIsoDate(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatHeaderDate(date: Date): string {
  return `${DAY_NAMES[(date.getDay() + 6) % 7]} ${date.getDate()} ${date.toLocaleString("en-US", {
    month: "short",
  })}`;
}

function formatTime(date: Date): string {
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

function parseDateDMY(value: string): Date | null {
  const trimmed = value.trim();
  // Primary format requested by user: DD/MM/YYYY
  if (trimmed.includes("/")) {
    const parts = trimmed.split("/");
    if (parts.length !== 3) {
      return null;
    }
    const [dd, mm, yyyy] = parts.map((part) => part.trim());
    if (!dd || !mm || !yyyy) {
      return null;
    }
    const isoDate = `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
    const parsed = new Date(`${isoDate}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  // Fallback for current CSV export variant: YYYY-MM-DD
  if (trimmed.includes("-")) {
    const parts = trimmed.split("-");
    if (parts.length !== 3) {
      return null;
    }
    const [yyyy, mm, dd] = parts.map((part) => part.trim());
    if (!dd || !mm || !yyyy) {
      return null;
    }
    const isoDate = `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
    const parsed = new Date(`${isoDate}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

function parseDateTimeDMYDot(value: string): Date | null {
  const trimmed = value.trim();
  const [datePart, rawTimePart] = trimmed.split(/\s+/);
  if (!datePart || !rawTimePart) {
    return null;
  }
  const parsedDate = parseDateDMY(datePart);
  if (!parsedDate) {
    return null;
  }

  // Support both "HH.MM" and "HH:MM(:SS)" variants.
  const timePart = rawTimePart.replace(/\./g, ":");
  const timeParts = timePart.split(":");
  const hh = timeParts[0]?.trim();
  const min = timeParts[1]?.trim();
  const sec = timeParts[2]?.trim() || "00";
  if (!hh || !min) {
    return null;
  }

  const isoDate = formatIsoDate(parsedDate);
  const isoDateTime = `${isoDate}T${hh.padStart(2, "0")}:${min.padStart(2, "0")}:${sec.padStart(2, "0")}`;
  const parsed = new Date(isoDateTime);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseNumericOrNull(value: string): number | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) {
    return null;
  }
  const numeric = Number(trimmed);
  return Number.isFinite(numeric) ? numeric : null;
}

function getDurationMinutes(start: Date, end: Date): number {
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
}

function parseRowsToMeetings(rows: CsvRow[]): Meeting[] {
  const parsedMeetings: Meeting[] = [];

  for (const row of rows) {
    const scheduledDate = parseDateDMY(row.group_task_scheduled_meeting_date);
    const startDateTime = parseDateTimeDMYDot(row.group_task_time_start);
    const endDateTime = parseDateTimeDMYDot(row.group_task_time_end);
    if (!scheduledDate || !startDateTime || !endDateTime) {
      continue;
    }

    parsedMeetings.push({
      group_id: row.group_id?.trim() ?? "",
      date: scheduledDate,
      day: row.group_task_scheduled_day_name?.trim() ?? "",
      start: startDateTime,
      end: endDateTime,
      agent_id: row.agent_id?.trim() ?? "",
      task_id: row.task_id?.trim() ?? "",
      expected_amount: parseNumericOrNull(row.group_task_expected_installment_amount),
      received_amount: parseNumericOrNull(row.group_task_received_installment_amount),
    });
  }

  return parsedMeetings;
}

function isAllDayEvent(meeting: Meeting): boolean {
  return formatTime(meeting.start) === "08:59" && formatTime(meeting.end) === "17:59";
}

function eventColor(meeting: Meeting): string {
  const duration = getDurationMinutes(meeting.start, meeting.end);
  if (duration > 120) {
    return "bg-orange-100 border-orange-300 text-orange-900";
  }
  if (duration === 30) {
    return "bg-blue-100 border-blue-300 text-blue-900";
  }
  return "bg-slate-100 border-slate-300 text-slate-900";
}

function isUnpaid(meeting: Meeting): boolean {
  if (meeting.expected_amount === null || meeting.received_amount === null) {
    return false;
  }
  return meeting.received_amount < meeting.expected_amount;
}

function formatIdr(amount: number): string {
  return idrFormatter.format(amount);
}

export default function Home() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentWeekStart, setCurrentWeekStart] = useState<Date>(getMonday(new Date()));
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"all" | "single">("all");
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function loadMeetingsFromCsv() {
      setIsLoading(true);
      setLoadError(null);

      try {
        const response = await fetch("/group_task.csv");
        if (!response.ok) {
          throw new Error(`Unable to load CSV (${response.status})`);
        }
        const csvText = await response.text();
        const parsed = Papa.parse<CsvRow>(csvText, {
          header: true,
          skipEmptyLines: true,
          transformHeader: (header) => header.trim(),
        });

        if (parsed.errors.length > 0) {
          throw new Error(parsed.errors[0].message);
        }

        if (isMounted) {
          const parsedMeetings = parseRowsToMeetings(parsed.data);
          console.log(
            "[calendar] first 5 parsed events",
            parsedMeetings.slice(0, 5).map((meeting) => ({
              group_id: meeting.group_id,
              date: formatIsoDate(meeting.date),
              start: formatTime(meeting.start),
              end: formatTime(meeting.end),
              agent_id: meeting.agent_id,
            })),
          );
          setMeetings(parsedMeetings);
        }
      } catch (error) {
        if (isMounted) {
          const message = error instanceof Error ? error.message : "Failed to parse CSV";
          setLoadError(message);
          setMeetings([]);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadMeetingsFromCsv();

    return () => {
      isMounted = false;
    };
  }, []);

  const weekDates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(currentWeekStart, i)),
    [currentWeekStart],
  );

  const agentIds = useMemo(
    () => ["all", ...Array.from(new Set(meetings.map((m) => m.agent_id))).sort()],
    [meetings],
  );

  const filteredMeetings = useMemo(() => {
    return meetings.filter((meeting) => {
      if (viewMode === "single" && agentFilter !== "all" && meeting.agent_id !== agentFilter) {
        return false;
      }
      return weekDates.some((date) => formatIsoDate(date) === formatIsoDate(meeting.date));
    });
  }, [agentFilter, meetings, viewMode, weekDates]);

  useEffect(() => {
    console.log("[calendar] events loaded", meetings.length);
    console.log("[calendar] events in displayed week", filteredMeetings.length);
  }, [meetings.length, filteredMeetings.length]);

  const allDayMeetings = filteredMeetings.filter(isAllDayEvent);
  const timedMeetings = filteredMeetings.filter((meeting) => !isAllDayEvent(meeting));

  const hours = Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, i) => START_HOUR + i);
  const totalGridMinutes = (END_HOUR - START_HOUR) * 60;
  const todayIso = formatIsoDate(new Date());

  const summary = useMemo(() => {
    const totalMeetings = filteredMeetings.length;
    const totalExpected = filteredMeetings.reduce((sum, meeting) => sum + (meeting.expected_amount ?? 0), 0);
    const totalReceived = filteredMeetings.reduce((sum, meeting) => sum + (meeting.received_amount ?? 0), 0);
    const collectionRate = totalExpected > 0 ? (totalReceived / totalExpected) * 100 : 0;
    return { totalMeetings, totalExpected, totalReceived, collectionRate };
  }, [filteredMeetings]);

  const goPrevWeek = () => setCurrentWeekStart((prev) => addDays(prev, -7));
  const goNextWeek = () => setCurrentWeekStart((prev) => addDays(prev, 7));
  const goToday = () => setCurrentWeekStart(getMonday(new Date()));

  return (
    <div className="min-h-screen bg-white p-3 text-slate-800 sm:p-6">
      <div className="mx-auto max-w-[1200px] rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
        <div className="mb-4 rounded-lg border border-blue-100 bg-gradient-to-r from-sky-50 via-white to-blue-50 p-3">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode("all")}
              className={`rounded-md border px-3 py-1.5 text-sm font-medium transition ${
                viewMode === "all"
                  ? "border-blue-300 bg-blue-100 text-blue-900"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              All Agents
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode("single");
                if (agentFilter === "all") {
                  const firstAgent = agentIds.find((id) => id !== "all");
                  if (firstAgent) {
                    setAgentFilter(firstAgent);
                  }
                }
              }}
              className={`rounded-md border px-3 py-1.5 text-sm font-medium transition ${
                viewMode === "single"
                  ? "border-blue-300 bg-blue-100 text-blue-900"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              Single Agent
            </button>
            <div className="ml-auto text-sm font-medium text-slate-600">
              {viewMode === "single" && agentFilter !== "all" ? `Viewing Agent ID: ${agentFilter}` : "Viewing: All agents"}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={goPrevWeek}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
              aria-label="Previous week"
            >
              {"<"}
            </button>
            <button
              type="button"
              onClick={goNextWeek}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
              aria-label="Next week"
            >
              {">"}
            </button>
            <button
              type="button"
              onClick={goToday}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50"
            >
              Today
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="agent-filter" className="text-sm font-medium text-slate-600">
              Agent:
            </label>
            <select
              id="agent-filter"
              value={agentFilter}
              onChange={(e) => setAgentFilter(e.target.value)}
              disabled={viewMode === "single" && agentIds.length <= 1}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:cursor-not-allowed disabled:bg-slate-100"
            >
              {(viewMode === "all" ? agentIds : agentIds.filter((id) => id !== "all")).map((id) => (
                <option key={id} value={id}>
                  {id === "all" ? "All agents" : id}
                </option>
              ))}
            </select>
          </div>
        </div>
        </div>

        {isLoading && (
          <div className="mb-3 rounded-md border border-sky-100 bg-sky-50 px-3 py-2 text-sm text-sky-800">
            Loading meetings from CSV...
          </div>
        )}
        {loadError && (
          <div className="mb-3 rounded-md border border-rose-100 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            Failed to load `group_task.csv`: {loadError}
          </div>
        )}

        <div className="overflow-x-auto">
          <div className="min-w-[900px]">
            <div className="grid grid-cols-[80px_repeat(7,minmax(0,1fr))] border border-slate-200">
              <div className="border-b border-r border-slate-200 bg-gradient-to-b from-slate-50 to-white px-2 py-3 text-xs font-semibold text-slate-500">
                Time
              </div>
              {weekDates.map((date) => (
                <div
                  key={formatIsoDate(date)}
                  className={`border-b border-r border-slate-200 px-2 py-3 text-center text-sm font-semibold last:border-r-0 ${
                    formatIsoDate(date) === todayIso
                      ? "bg-blue-50 text-blue-900"
                      : "bg-gradient-to-b from-slate-50 to-white text-slate-800"
                  }`}
                >
                  {formatHeaderDate(date)}
                </div>
              ))}

              <div className="border-b border-r border-slate-200 bg-white px-2 py-3 text-xs font-semibold text-slate-500">
                All Day
              </div>
              {weekDates.map((date) => {
                const dateKey = formatIsoDate(date);
                const dayEvents = allDayMeetings.filter((m) => formatIsoDate(m.date) === dateKey);
                return (
                  <div
                    key={`allday-${dateKey}`}
                    className={`min-h-[72px] space-y-1 border-b border-r border-slate-200 p-2 last:border-r-0 ${
                      dateKey === todayIso ? "bg-blue-50/50" : "bg-white"
                    }`}
                  >
                    {dayEvents.map((meeting) => (
                      <button
                        key={`${meeting.group_id}-${meeting.task_id}`}
                        type="button"
                        onClick={() => setSelectedMeeting(meeting)}
                        className={`relative w-full rounded-md border p-2 text-left text-xs shadow-sm transition hover:shadow ${eventColor(meeting)}`}
                      >
                        {isUnpaid(meeting) && (
                          <span className="absolute right-2 top-2 inline-block h-2 w-2 rounded-full bg-rose-500" />
                        )}
                        <div className="font-bold">{meeting.group_id}</div>
                        <div>Agent {meeting.agent_id}</div>
                        <div>
                          {formatTime(meeting.start)} - {formatTime(meeting.end)}
                        </div>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-[80px_repeat(7,minmax(0,1fr))] border-x border-b border-slate-200">
              <div className="relative border-r border-slate-200">
                {hours.map((hour) => (
                  <div
                    key={hour}
                    className="h-[60px] border-b border-slate-200 px-2 pt-1 text-xs text-slate-500 last:border-b-0"
                  >
                    {`${String(hour).padStart(2, "0")}:00`}
                  </div>
                ))}
              </div>

              {weekDates.map((date) => {
                const dateKey = formatIsoDate(date);
                const dayTimedEvents = timedMeetings.filter((m) => formatIsoDate(m.date) === dateKey);
                return (
                  <div
                    key={`timed-${dateKey}`}
                    className={`relative border-r border-slate-200 last:border-r-0 ${
                      dateKey === todayIso ? "bg-blue-50/40" : ""
                    }`}
                    style={{ height: `${hours.length * HOUR_HEIGHT}px` }}
                  >
                    {hours.map((hour) => (
                      <div
                        key={`${dateKey}-${hour}`}
                        className="h-[60px] border-b border-slate-200 last:border-b-0"
                      />
                    ))}

                    {dayTimedEvents.map((meeting) => {
                      const startMinutes = meeting.start.getHours() * 60 + meeting.start.getMinutes();
                      const endMinutes = meeting.end.getHours() * 60 + meeting.end.getMinutes();
                      const startOffset = Math.max(0, startMinutes - START_HOUR * 60);
                      const endOffset = Math.min(totalGridMinutes, endMinutes - START_HOUR * 60);
                      const top = (startOffset / 60) * HOUR_HEIGHT;
                      const height = Math.max(24, ((endOffset - startOffset) / 60) * HOUR_HEIGHT);

                      return (
                        <button
                          key={`${meeting.group_id}-${meeting.task_id}`}
                          type="button"
                          onClick={() => setSelectedMeeting(meeting)}
                          className={`absolute left-1 right-1 overflow-hidden rounded-md border p-2 text-left text-xs shadow-sm transition hover:shadow-md ${eventColor(meeting)}`}
                          style={{ top: `${top}px`, height: `${height}px` }}
                        >
                          {isUnpaid(meeting) && (
                            <span className="absolute right-2 top-2 inline-block h-2 w-2 rounded-full bg-rose-500" />
                          )}
                          <div className="font-bold">{meeting.group_id}</div>
                          <div>Agent {meeting.agent_id}</div>
                          <div>
                            {formatTime(meeting.start)} - {formatTime(meeting.end)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md bg-white p-3 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Total Meetings (Week)</p>
            <p className="text-lg font-semibold text-slate-800">{summary.totalMeetings}</p>
          </div>
          <div className="rounded-md bg-white p-3 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Total Expected Amount</p>
            <p className="text-lg font-semibold text-slate-800">{formatIdr(summary.totalExpected)}</p>
          </div>
          <div className="rounded-md bg-white p-3 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Total Received Amount</p>
            <p className="text-lg font-semibold text-slate-800">{formatIdr(summary.totalReceived)}</p>
          </div>
          <div className="rounded-md bg-white p-3 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Overall Collection Rate</p>
            <p className="text-lg font-semibold text-slate-800">{summary.collectionRate.toFixed(2)}%</p>
          </div>
        </div>
      </div>

      {selectedMeeting && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4"
          onClick={() => setSelectedMeeting(null)}
          role="presentation"
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-800">Meeting Details</h2>
              <button
                type="button"
                onClick={() => setSelectedMeeting(null)}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm hover:bg-slate-50"
              >
                Close
              </button>
            </div>

            <div className="space-y-2 text-sm text-slate-700">
              <p>
                <span className="font-semibold">Group ID:</span> {selectedMeeting.group_id}
              </p>
              <p>
                <span className="font-semibold">Agent ID:</span> {selectedMeeting.agent_id}
              </p>
              <p>
                <span className="font-semibold">Task ID:</span> {selectedMeeting.task_id}
              </p>
              <p>
                <span className="font-semibold">Expected Amount:</span>{" "}
                {selectedMeeting.expected_amount === null
                  ? "N/A"
                  : formatIdr(selectedMeeting.expected_amount)}
              </p>
              <p>
                <span className="font-semibold">Received Amount:</span>{" "}
                {selectedMeeting.received_amount === null
                  ? "N/A"
                  : formatIdr(selectedMeeting.received_amount)}
              </p>
              <p>
                <span className="font-semibold">Collection Rate:</span>{" "}
                {selectedMeeting.expected_amount && selectedMeeting.expected_amount > 0
                  ? `${(((selectedMeeting.received_amount ?? 0) / selectedMeeting.expected_amount) * 100).toFixed(2)}%`
                  : "N/A"}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
