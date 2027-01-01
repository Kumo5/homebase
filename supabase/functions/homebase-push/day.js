// Automatisch gepackt aus src/app/push/day.ts, nicht von Hand ändern (day.test.ts)
import { addDays as addDays$1, addMonths, differenceInCalendarDays, differenceInCalendarMonths, format, getDaysInMonth, isValid, parseISO, setDate, startOfISOWeek, startOfMonth } from "npm:date-fns@4.4.0";
import { v5 } from "npm:uuid@14.0.3";
// src/shared/household/ids.ts
/**
* Namensraum für die festen IDs (UUID v5). Steht genauso in
* supabase/migrations/0002_fundament.sql (homebase_private.personal_household_id) und
* darf NIE geändert werden – sonst passen die IDs nicht mehr zu den Server-Regeln.
*/
const HOMEBASE_ID_NAMESPACE = "ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989";
// src/shared/lib/days.ts
/**
* Kalendertage ohne Uhrzeit als „JJJJ-MM-TT“ (so speichert sie auch die Datenbank). Gerechnet wird mit dem lokalen
* Datum des Geräts, Sommer- und Winterzeit spielen dadurch keine Rolle.
*/
const MIN_DAY = "2000-01-01";
const MAX_DAY = "2200-12-31";
function toDate(day) {
	return parseISO(day);
}
function toDay(date) {
	return format(date, "yyyy-MM-dd");
}
/** Heutiges lokales Datum */
function localToday(now = /* @__PURE__ */ new Date()) {
	return toDay(now);
}
function addDays(day, amount) {
	return toDay(addDays$1(toDate(day), amount));
}
/** Montag der Woche, in der `day` liegt */
function mondayOf(day) {
	return toDay(startOfISOWeek(toDate(day)));
}
/** Tage von `from` bis `day`: morgen = 1, gestern = −1 */
function daysBetween(from, day) {
	return differenceInCalendarDays(toDate(day), toDate(from));
}
/** Echter Kalendertag im erlaubten Bereich? (31. Februar → nein) */
function isDay(value) {
	return isDayBetween(value, MIN_DAY, MAX_DAY);
}
function isDayBetween(value, min, max) {
	return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= min && value <= max && isValid(parseISO(value));
}
// src/shared/recurrence/recurrence.ts
/** Montag zuerst */
const WEEKDAYS = [
	"MO",
	"TU",
	"WE",
	"TH",
	"FR",
	"SA",
	"SU"
];
const PATTERN = /^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(?:;INTERVAL=([1-9][0-9]{0,2}))?(?:;BYDAY=((?:MO|TU|WE|TH|FR|SA|SU)(?:,(?:MO|TU|WE|TH|FR|SA|SU))*))?(?:;BYMONTHDAY=([1-9]|[12][0-9]|3[01]))?(?:;UNTIL=([0-9]{8}))?$/;
/** null = keine gültige Regel */
function parseRecurrence(text) {
	const match = text ? PATTERN.exec(text) : null;
	if (!match) return null;
	const freq = match[1];
	if (match[3] && freq !== "WEEKLY") return null;
	if (match[4] && freq !== "MONTHLY" && freq !== "YEARLY") return null;
	const until = match[5] ? `${match[5].slice(0, 4)}-${match[5].slice(4, 6)}-${match[5].slice(6)}` : null;
	return {
		freq,
		interval: match[2] ? Number(match[2]) : 1,
		byDay: match[3] ? sortDays(match[3].split(",")) : [],
		byMonthDay: match[4] ? Number(match[4]) : null,
		until: until && isDay(until) ? until : null
	};
}
function sortDays(days) {
	return WEEKDAYS.filter((d) => days.includes(d));
}
function weekdayOf(day) {
	return WEEKDAYS[(toDate(day).getDay() + 6) % 7];
}
/**
* Nächster Termin nach `after`, gerechnet im Rhythmus der Fälligkeit `dueOn` (nicht ab heute: Müll bleibt dienstags).
* null = Die Wiederholung ist zu Ende.
*/
function nextOccurrence(rule, dueOn, after) {
	const next = findNext(rule, dueOn, after > dueOn ? after : dueOn);
	if (next > "2200-12-31" || rule.until && next > rule.until) return null;
	return next;
}
function findNext(rule, dueOn, from) {
	if (rule.freq === "DAILY") return addDays(dueOn, (Math.floor(daysBetween(dueOn, from) / rule.interval) + 1) * rule.interval);
	if (rule.freq === "WEEKLY") {
		const days = rule.byDay.length ? sortDays(rule.byDay) : [weekdayOf(dueOn)];
		const firstWeek = toDay(startOfISOWeek(toDate(dueOn)));
		let week = Math.floor(daysBetween(firstWeek, from) / 7 / rule.interval) * rule.interval;
		for (;;) {
			for (const d of days) {
				const candidate = addDays(firstWeek, week * 7 + WEEKDAYS.indexOf(d));
				if (candidate > from) return candidate;
			}
			week += rule.interval;
		}
	}
	const step = rule.freq === "YEARLY" ? rule.interval * 12 : rule.interval;
	const firstMonth = startOfMonth(toDate(dueOn));
	const wanted = rule.byMonthDay ?? toDate(dueOn).getDate();
	let months = Math.floor(differenceInCalendarMonths(toDate(from), firstMonth) / step) * step;
	for (;;) {
		const month = addMonths(firstMonth, months);
		const candidate = toDay(setDate(month, Math.min(wanted, getDaysInMonth(month))));
		if (candidate > from) return candidate;
		months += step;
	}
}
// src/modules/calendar/data/occurrences.ts
/** Sichtbare Termine. Fremdes Privates kommt nie vom Server; der Filter hier ist nur die zweite Sicherung. */
function calendarRows(events, changes, userId) {
	const byEvent = /* @__PURE__ */ new Map();
	for (const change of changes) {
		if (change.deleted_at) continue;
		const list = byEvent.get(change.event_id);
		if (list) list.push(change);
		else byEvent.set(change.event_id, [change]);
	}
	return {
		events: events.filter((e) => !e.deleted_at && !e.moved_to_private && (e.visibility === "household" || e.created_by === userId)),
		changes: byEvent
	};
}
const hhmm = (time) => time?.slice(0, 5) ?? null;
/** Der Termin, wie ihn die Serie für diesen Tag vorsieht */
function plannedDay(event, day) {
	return {
		title: event.title,
		starts_on: day,
		start_time: hhmm(event.start_time),
		ends_on: addDays(day, daysBetween(event.starts_on, event.ends_on)),
		end_time: hhmm(event.end_time),
		location: event.location,
		notes: event.notes,
		color: event.color,
		participants: event.participants
	};
}
/** Inhalt eines einzeln geänderten Tages; null = nur abgesagt, ohne eigenen Inhalt */
function changedDay(change) {
	if (!change.title || !change.starts_on || !change.ends_on) return null;
	return {
		title: change.title,
		starts_on: change.starts_on,
		start_time: hhmm(change.start_time),
		ends_on: change.ends_on,
		end_time: hhmm(change.end_time),
		location: change.location,
		notes: change.notes,
		color: change.color,
		participants: change.participants
	};
}
/** Findet der Termin nach seinem Rhythmus an diesem Tag statt? (Einzelne Absagen zählen hier nicht.) */
function isPlanned(event, day) {
	const rule = parseRecurrence(event.recurrence);
	if (day === event.starts_on) return true;
	return Boolean(rule) && day > event.starts_on && nextOccurrence(rule, event.starts_on, addDays(day, -1)) === day;
}
function occurrence(event, originalOn, content, changed) {
	return {
		...content,
		key: `${event.id}:${originalOn}`,
		event,
		originalOn,
		isSeries: Boolean(event.recurrence),
		changed
	};
}
/** Alle Tage eines Termins, die [from, to] berühren */
function occurrencesOf(event, changes, from, to) {
	const rule = parseRecurrence(event.recurrence);
	if (!rule) {
		if (event.starts_on > to || event.ends_on < from) return [];
		return [occurrence(event, event.starts_on, plannedDay(event, event.starts_on), false)];
	}
	const result = [];
	const replaced = /* @__PURE__ */ new Set();
	for (const change of changes) {
		replaced.add(change.original_on);
		const content = change.cancelled ? null : changedDay(change);
		if (!content || content.starts_on > to || content.ends_on < from || !isPlanned(event, change.original_on)) continue;
		result.push(occurrence(event, change.original_on, content, true));
	}
	const first = addDays(from, -daysBetween(event.starts_on, event.ends_on));
	let day = event.starts_on >= first ? event.starts_on : nextOccurrence(rule, event.starts_on, addDays(first, -1));
	while (day && day <= to) {
		if (!replaced.has(day)) result.push(occurrence(event, day, plannedDay(event, day), false));
		day = nextOccurrence(rule, event.starts_on, day);
	}
	return result;
}
/** Ganztägiges zuerst, dann nach Uhrzeit, dann nach Titel */
function compare(a, b) {
	return a.starts_on.localeCompare(b.starts_on) || (a.start_time ?? "").localeCompare(b.start_time ?? "") || a.title.localeCompare(b.title, "de") || a.key.localeCompare(b.key);
}
function occurrencesIn(rows, from, to) {
	const { keep } = rows;
	const all = (keep ? rows.events.filter((event) => keep({
		participants: event.participants,
		event
	}) || rows.changes.get(event.id)?.some((c) => c.starts_on && c.ends_on && c.starts_on <= to && c.ends_on >= from && keep({
		participants: c.participants,
		event
	}))) : rows.events).flatMap((e) => occurrencesOf(e, rows.changes.get(e.id) ?? [], from, to));
	return (keep ? all.filter(keep) : all).sort(compare);
}
/** Letzter Tag, an dem er zu sehen ist: Endet er um Mitternacht, gehört der neue Tag nicht mehr dazu */
function lastShownDay(item) {
	return item.end_time === "00:00" && item.ends_on > item.starts_on ? addDays(item.ends_on, -1) : item.ends_on;
}
/** Agenda: Jeder Termin steht einmal, an seinem ersten Tag. Läuft er schon, steht er am Anfang der Agenda. */
function agenda(rows, from, to) {
	const days = /* @__PURE__ */ new Map();
	for (const item of occurrencesIn(rows, from, to)) {
		if (lastShownDay(item) < from) continue;
		const day = item.starts_on < from ? from : item.starts_on;
		days.set(day, [...days.get(day) ?? [], item]);
	}
	return [...days].map(([day, items]) => ({
		day,
		items
	})).sort((a, b) => a.day.localeCompare(b.day));
}
/** Zahl am Symbol und Karte „Heute“: Ganztägiges zuerst, dann nach Uhrzeit; was gestern begonnen hat, zählt ab Mitternacht */
function todaysEvents(rows, today) {
	const from = (o) => o.start_time ? o.starts_on < today ? "00:00" : o.start_time : "";
	return agenda(rows, today, today).flatMap((d) => d.items).sort((a, b) => from(a).localeCompare(from(b)) || a.title.localeCompare(b.title, "de"));
}
// src/modules/tasks/data/due.ts
/** Feste ID: Haken zwei Geräte offline dieselbe Fälligkeit ab, entsteht trotzdem nur ein Eintrag. */
function completionId(taskId, dueOn) {
	return v5(`${taskId.toLowerCase()}:done:${dueOn ?? "once"}`, HOMEBASE_ID_NAMESPACE);
}
function liveCompletions(rows) {
	return new Map(rows.filter((c) => !c.deleted_at).map((c) => [c.id, c]));
}
/**
* Reihum: die nächste Person nach `current`, Gäste und Ausgetretene werden übersprungen.
* `current` unbekannt oder nicht (mehr) in der Runde: die erste aktive. Niemand mehr aktiv: null.
*/
function nextInRotation(rotation, current, active) {
	const start = current ? rotation.indexOf(current) : -1;
	for (let i = 1; i <= rotation.length; i++) {
		const candidate = rotation[(start + i) % rotation.length];
		if (active.has(candidate)) return candidate;
	}
	return null;
}
function personOnDuty(rotation, person, active) {
	return person && rotation.includes(person) && active.has(person) ? person : nextInRotation(rotation, person, active);
}
/** Termin nach dem Abhaken von `due` am Tag `doneOn`; null = Die Wiederholung ist zu Ende. */
function dueAfter(rule, afterDone, due, doneOn) {
	if (!afterDone) return nextOccurrence(rule, due, doneOn);
	const next = nextOccurrence({
		...rule,
		byDay: [],
		byMonthDay: null
	}, doneOn, doneOn);
	if (!next || next > due) return next;
	const dayAfter = addDays(due, 1);
	return dayAfter > "2200-12-31" || rule.until && dayAfter > rule.until ? null : dayAfter;
}
const MAX_STEPS = 5e3;
/**
* Wirksamer Termin UND wer dann dran ist (gehört immer zusammen). Meist steht beides einfach in der Zeile. Hat aber
* ein Gerät mit altem Stand die Aufgabe bearbeitet, steht dort wieder ein schon abgehakter Termin: Dann gilt der
* nächste, sonst verschwände die Aufgabe aus allen Listen, und reihum wäre dieselbe Person zweimal dran.
*/
function effectiveDue(task, live, active) {
	const rule = parseRecurrence(task.recurrence);
	if (!rule || !task.due_on) return {
		due_on: task.due_on,
		assigned_to: task.assigned_to,
		done: live.has(completionId(task.id, null))
	};
	const rotation = task.rotation ?? null;
	let due = task.due_on;
	let person = rotation ? personOnDuty(rotation, task.assigned_to, active) : task.assigned_to;
	for (let i = 0; i < MAX_STEPS; i++) {
		const completion = live.get(completionId(task.id, due));
		if (!completion) return {
			due_on: due,
			assigned_to: person,
			done: false
		};
		const next = dueAfter(rule, task.repeat_mode === "after_done", due, localToday(new Date(completion.completed_at)));
		if (!next) return {
			due_on: due,
			assigned_to: person,
			done: true
		};
		if (rotation) person = nextInRotation(rotation, completion.assigned_to ?? person, active);
		due = next;
	}
	return {
		due_on: due,
		assigned_to: person,
		done: false
	};
}
// src/modules/tasks/data/duty.ts
/**
* Wochendienst (0025, docs/VISION.md 6.9): Eine Person ist von Montag bis Sonntag für die Putzaufgaben da, bei denen niemand eingetragen ist.
* Wer das ist, wird nur gerechnet und nie in die Aufgaben geschrieben: Ausschalten stellt alles wieder her.
*/
/**
* Wer hat an `day` Dienst? Gezählt wird in Kalenderwochen ab `starts_on` durch die gespeicherte Reihenfolge. Ist die Person nicht (mehr) dabei
* oder Gast, springt die nächste ein; die Wochen der anderen verschieben sich dadurch nicht. null = aus oder niemand da.
*/
function dutyOn(duty, day, active) {
	if (!duty || !duty.active || duty.deleted_at || !duty.members.length) return null;
	const weeks = daysBetween(duty.starts_on, mondayOf(day)) / 7;
	const size = duty.members.length;
	const person = duty.members[(weeks % size + size) % size];
	return active.has(person) ? person : nextInRotation(duty.members, person, active);
}
// src/modules/tasks/data/views.ts
/** Wer kann zuständig sein? Alle aktiven Mitglieder außer Gästen (Gäste dürfen nichts abhaken) */
function assignableMembers(members) {
	return members.filter((m) => !m.former && m.role !== "guest");
}
/** Wer hat für einen Termin Wochendienst? Überfälliges und Undatiertes gehört der Person, die jetzt dran ist. */
function dutyFor({ duty, today }, dueOn, active) {
	return dutyOn(duty, dueOn && dueOn > today ? dueOn : today, active);
}
/** Sichtbare Aufgaben. Fremdes Privates kommt nie vom Server; der Filter hier ist nur die zweite Sicherung. */
function toTaskViews(tasks, completions, members, userId, categories = [], week = null) {
	const live = liveCompletions(completions);
	const byId = new Map(assignableMembers(members).map((m) => [m.id, m]));
	const active = new Set(byId.keys());
	const categoryById = new Map(categories.map((c) => [c.id, c]));
	return tasks.filter((t) => !t.deleted_at && !t.moved_to_private && (t.visibility === "household" || t.created_by === userId)).map((t) => {
		const now = effectiveDue(t, live, active);
		const category = t.category_id && categoryById.get(t.category_id) || null;
		const entered = now.assigned_to && byId.get(now.assigned_to) || null;
		const onDuty = !entered && week && t.visibility === "household" && category?.cleaning_area ? dutyFor(week, now.due_on, active) : null;
		const assignee = entered ?? (onDuty ? byId.get(onDuty) : null);
		const next = t.rotation && entered ? nextInRotation(t.rotation, entered.id, active) : null;
		return {
			...t,
			...now,
			assignee,
			onDuty: Boolean(onDuty),
			mine: t.visibility === "private" || Boolean(assignee?.isMe),
			nextUp: next && next !== assignee?.id ? byId.get(next) : null,
			category
		};
	});
}
function openTasks(views) {
	return views.filter((t) => !t.done);
}
/** Datum, dann Uhrzeit (ohne Uhrzeit zuletzt), dann Reihenfolge des Anlegens; ohne Datum ganz hinten */
function compareTasks(a, b) {
	return (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999") || (a.due_time ?? "99").localeCompare(b.due_time ?? "99") || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}
function isCleaning(task) {
	return Boolean(task.category?.cleaning_area);
}
const tabOf = (task) => isCleaning(task) ? "putzplan" : "todos";
const inTab = (tasks, tab) => tasks.filter((task) => tabOf(task) === tab);
/** Kachel: fällige Aufgaben (überfällig + heute), die mir oder niemandem zugeteilt sind */
function tileTasks(open, today) {
	return open.filter((t) => t.due_on && t.due_on <= today && (t.mine || !t.assignee)).sort(compareTasks);
}
// src/modules/calendar/data/filter.ts
/**
* Gehört der Termin zu dieser Person? Ohne eingetragene Person bleibt er sichtbar, weil er alle betreffen kann; wer nicht
* mehr dabei ist, zählt nicht. „Nur für mich“ gehört immer zu mir.
*/
function eventMatches(item, person, active) {
	if (item.event.visibility === "private") return person.isMe;
	const present = item.participants.filter((id) => active.has(id));
	return !present.length || present.includes(person.id);
}
// src/modules/calendar/data/reminder.ts
/** Wann erinnert wird, „2027-01-12T18:20“ in deutscher Uhrzeit. Dieselbe Regel wie homebase_private.push_remind_at (0029) */
function remindAt({ starts_on, start_time }, minutes) {
	if (!start_time) return minutes === 1440 ? `${addDays(starts_on, -1)}T18:00` : `${starts_on}T08:00`;
	const total = Number(start_time.slice(0, 2)) * 60 + Number(start_time.slice(3, 5)) - minutes;
	const ofDay = (total % 1440 + 1440) % 1440;
	return `${addDays(starts_on, Math.floor(total / 1440))}T${String(Math.floor(ofDay / 60)).padStart(2, "0")}:${String(ofDay % 60).padStart(2, "0")}`;
}
// src/app/push/now.ts
/** So spät darf eine Erinnerung noch kommen, falls ein Lauf ausfiel (wie push_reminder_due in 0029) */
const LATE_MINUTES = 30;
const SHORT_MAX = 80;
const clock = (time) => time.slice(0, 5).replace(/^0/, "");
const short = (text) => [...text].length > SHORT_MAX ? `${[...text].slice(0, 79).join("")}…` : text;
const inHousehold = (page, id) => `${page}${page.includes("?") ? "&" : "?"}haushalt=${id}`;
function minutesBetween(from, to) {
	const ofDay = (at) => Number(at.slice(11, 13)) * 60 + Number(at.slice(14, 16));
	return daysBetween(from.slice(0, 10), to.slice(0, 10)) * 1440 + ofDay(to) - ofDay(from);
}
/** Alle Erinnerungen, die jetzt fällig sind. `now` in deutscher Uhrzeit, „2027-01-12T18:20“ */
function reminders(households, userId, now, detailed) {
	const today = now.slice(0, 10);
	return households.flatMap((h) => {
		const active = new Set(h.members.filter((m) => m.role !== "guest").map((m) => m.id));
		const me = h.members.find((m) => m.isMe);
		if (!me) return [];
		return occurrencesIn(calendarRows(h.events, h.changes, userId), addDays(today, -1), addDays(today, 1)).flatMap((o) => {
			const minutes = o.event.reminder_minutes;
			if (minutes == null || !eventMatches(o, me, active)) return [];
			const late = minutesBetween(remindAt(o, minutes), now);
			if (late < 0 || late >= LATE_MINUTES) return [];
			const at = o.start_time ? ` um ${clock(o.start_time)}` : "";
			const when = o.starts_on === today ? "Heute" : o.starts_on === addDays(today, 1) ? "Morgen" : shortDay(o.starts_on);
			return [{
				event_id: o.event.id,
				starts_at: `${o.starts_on}T${o.start_time ?? "00:00"}`,
				title: detailed ? `${short(o.title)}${at}` : `Termin ${when.toLowerCase()}${at}`,
				body: detailed ? [when, o.location && short(o.location)].filter(Boolean).join(", ") : "",
				page: inHousehold(`/kalender?termin=${o.event.id}&tag=${o.originalOn}`, h.household_id),
				tag: `termin-${o.key}`,
				ttl: o.start_time && minutes < 1440 ? 3600 : 21600
			}];
		});
	});
}
const groupOf = (n) => n.kind === "event" && n.moved ? "moved" : n.kind;
const GROUPS = {
	task: {
		sign: "✅",
		one: "Neue Aufgabe für dich",
		more: "neue Aufgaben für dich",
		page: "/aufgaben"
	},
	event: {
		sign: "📅",
		one: "Neuer Termin mit dir",
		more: "neue Termine mit dir",
		page: "/kalender"
	},
	moved: {
		sign: "🕐",
		one: "Termin verlegt",
		more: "Termine verlegt",
		page: "/kalender"
	},
	member: {
		sign: "👋",
		one: "Neu im Haushalt",
		more: "neu im Haushalt",
		page: "/"
	}
};
function newsText(n, household) {
	if (n.kind === "member") return `${n.title ?? "Jemand"} ist jetzt in „${household}“`;
	if (n.kind === "task" || !n.starts_on) return n.title ?? "";
	const when = [n.series ? "" : shortDay(n.starts_on), n.start_time ? `${n.series ? "" : "um "}${clock(n.start_time)}` : ""].filter(Boolean).join(" ");
	return when ? `${n.title} (${when})` : n.title ?? "";
}
function pageOf(n) {
	if (n.kind === "task") return n.cleaning ? `/putzplan?ansicht=bereiche&aufgabe=${n.id}` : `/aufgaben?ansicht=alle&aufgabe=${n.id}`;
	if (n.kind === "event") return `/kalender?termin=${n.id}${n.day || n.starts_on ? `&tag=${n.day ?? n.starts_on}` : ""}`;
	return GROUPS.member.page;
}
/** Eine Meldung für alles Neue; null = nichts davon stimmt noch */
function newsMessage(households, detailed) {
	const all = households.flatMap((h) => h.news.filter((n) => !n.day || !h.news.some((s) => s.id === n.id && !s.day)).map((n) => ({
		n,
		household: h
	})));
	if (!all.length) return null;
	const groups = Object.keys(GROUPS).map((key) => ({
		...GROUPS[key],
		key,
		items: all.filter(({ n }) => groupOf(n) === key)
	})).filter((g) => g.items.length);
	const title = groups.map((g) => g.items.length === 1 ? g.one : `${g.items.length} ${g.more}`).join(" · ");
	const body = groups.map((g) => {
		const names = new Set(g.items.map(({ n }) => n.by));
		const by = g.key !== "member" && names.size === 1 ? [...names][0] : null;
		return line({
			sign: [groups.length > 1 ? g.sign : "", by ? `${by}:` : ""].filter(Boolean).join(" "),
			items: g.items.map(({ n, household }) => newsText(n, household.name))
		}).trim();
	});
	const where = new Set(all.map(({ household }) => household.household_id));
	const pages = new Set(groups.map((g) => g.page));
	const page = all.length === 1 ? pageOf(all[0].n) : pages.size === 1 ? [...pages][0] : "/";
	return {
		title,
		body: detailed ? body.join("\n") : "",
		page: where.size === 1 ? inHousehold(page, [...where][0]) : page
	};
}
// src/app/push/day.ts
const LINES_MAX = 4;
/** So viel passt auf dem Handy in eine Zeile */
const LINE_MAX = 36;
const ITEM_MAX = 80;
const many = (count, one, more) => `${count} ${count === 1 ? one : more}`;
const shortDay = (day) => `${Number(day.slice(8))}.${Number(day.slice(5, 7))}.`;
/** Was heute ansteht, immer in derselben Reihenfolge; leere Bereiche fehlen */
function areas(households, userId, day) {
	const events = todaysEvents(calendarRows(households.flatMap((h) => h.events), households.flatMap((h) => h.changes), userId), day);
	let onDuty = false;
	const open = households.flatMap((h) => {
		const members = h.members.map((m) => ({
			...m,
			former: false,
			name: null,
			nameMissing: false
		}));
		const active = new Set(assignableMembers(members).map((m) => m.id));
		const person = dutyOn(h.duty, day, active);
		onDuty ||= members.some((m) => m.isMe && m.id === person);
		return openTasks(toTaskViews(h.tasks, h.completions, members, userId, h.categories, {
			duty: h.duty,
			today: day
		}));
	});
	const todos = tileTasks(inTab(open, "todos"), day);
	const chores = tileTasks(inTab(open, "putzplan"), day);
	const duty = onDuty && mondayOf(day) === day;
	const dishes = households.flatMap((h) => h.dishes);
	const stock = households.flatMap((h) => h.stock).sort((a, b) => a.expires_on.localeCompare(b.expires_on));
	const deadlines = households.flatMap((h) => h.deadlines).sort((a, b) => a.cancel_by.localeCompare(b.cancel_by));
	return [
		{
			kind: "calendar",
			sign: "📅",
			count: many(events.length, "Termin", "Termine"),
			items: events.map((e) => e.start_time && e.starts_on === day ? `${e.start_time.replace(/^0/, "")} ${e.title}` : e.title)
		},
		{
			kind: "tasks",
			sign: "✅",
			count: many(todos.length, "Aufgabe", "Aufgaben"),
			items: todos.map((task) => task.title)
		},
		{
			kind: "cleaning",
			sign: "🧹",
			count: chores.length ? many(chores.length, "Putzaufgabe", "Putzaufgaben") : "Wochendienst",
			items: [...duty ? ["Du hast Wochendienst"] : [], ...chores.map((task) => task.title)]
		},
		{
			kind: "recipes",
			sign: "🍝",
			count: many(dishes.length, "Gericht", "Gerichte"),
			items: dishes
		},
		{
			kind: "pantry",
			sign: "⏳",
			count: many(stock.length, "läuft ab", "laufen ab"),
			items: stock.map((s) => `${s.name} (${s.expires_on === day ? "heute" : `bis ${shortDay(s.expires_on)}`})`)
		},
		{
			kind: "finance",
			sign: "📄",
			count: many(deadlines.length, "Kündigungsfrist", "Kündigungsfristen"),
			items: deadlines.map((d) => `${d.title} (bis ${shortDay(d.cancel_by)})`)
		}
	].filter((a) => a.items.length > 0);
}
/** So viele Einträge, wie in eine Zeile passen (mindestens einer), der Rest als „+2 weitere“ */
function line({ sign, items }) {
	const texts = items.map((text) => text.length > ITEM_MAX ? `${text.slice(0, 79)}…` : text);
	let shown = 1;
	const build = (n) => texts.slice(0, n).join(", ") + (n < texts.length ? ` +${texts.length - n} weitere` : "");
	while (shown < texts.length && build(shown + 1).length <= LINE_MAX) shown++;
	return `${sign} ${build(shown)}`;
}
/** Text der Meldung; null = heute ist nichts los. `muted`: abgeschaltete Bereiche */
function dayMessage(households, userId, day, muted, detailed) {
	const list = areas(households, userId, day).filter((a) => !muted.includes(a.kind));
	if (!list.length) return null;
	const title = `Dein Tag: ${list.slice(0, 2).map((a) => a.count).join(" · ")}`;
	if (!detailed) return {
		title,
		body: ""
	};
	const rest = list.slice(LINES_MAX).map((a) => ` · ${a.sign} ${a.items.length}`).join("");
	return {
		title,
		body: list.slice(0, LINES_MAX).map(line).join("\n") + rest
	};
}
export { dayMessage, line, newsMessage, reminders, shortDay };
