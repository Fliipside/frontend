import fixture from "./accountDemo.json";
import type { Customer, Fields, RecordItem, State } from "./model";

const fieldKeys: Record<string, keyof Fields> = {
  requirement: "need",
  price_reaction: "price",
  promise: "promise",
  purchase_timing: "timing",
  buying_signal: "signal",
  decision: "decision",
};

const time = (seconds: number) =>
  [Math.floor(seconds / 60), Math.floor(seconds % 60)]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");

export function applyAccountDemo(state: State, serverCustomers: Customer[]): State {
  if (state.demoDataset === fixture.dataset_id) return state;
  const customers = new Map(fixture.customers.map((seed) => [
    seed.id,
    serverCustomers.find((customer) =>
      customer.email === seed.email && customer.name === seed.company_name && customer.person === seed.name),
  ]));
  if ([...customers.values()].some((customer) => !customer)) return state;
  const records: RecordItem[] = fixture.interactions.map((interaction) => {
    const customer = customers.get(interaction.customer_id)!;
    const action = fixture.actions.find((item) => item.evidence.interaction_id === interaction.id)!;
    const source = interaction.voice_analysis_result.utterances;
    const lines = source.map((utterance) => ({
      time: time(utterance.start),
      speaker: utterance.role === "me" ? "이지원" : customer.person,
      text: utterance.text,
    }));
    return {
      id: interaction.id,
      customer: customer.id,
      title: interaction.title,
      date: interaction.occurred_at.slice(0, 10),
      duration: time(source.at(-1)!.end),
      kind: interaction.kind === "meeting" ? "미팅" : "통화",
      scope: "team",
      fields: Object.fromEntries(interaction.facts.map((fact) =>
        [fieldKeys[fact.type], fact.content])) as Fields,
      dueDate: action.due_on,
      self: "이지원",
      client: customer.person,
      confirmed: true,
      lines,
      actionTitle: action.title,
      actionEvidence: lines[source.findIndex((utterance) => utterance.id === action.evidence.utterance_id)],
      introPath: fixture.introduction_paths.find((path) => path.customer_id === interaction.customer_id)?.people,
    };
  });
  const meetings = fixture.calendar_events.map((event) => ({
    id: event.id,
    customer: customers.get(event.customer_id)!.id,
    title: event.title,
    date: event.start_at.slice(0, 10),
    start: event.start_at.slice(11, 16),
    end: event.end_at.slice(11, 16),
    place: event.location,
    actionRecordId: fixture.actions.find((action) => action.id === event.action_id)!.evidence.interaction_id,
  }));
  return {
    ...state,
    demoDataset: fixture.dataset_id,
    clock: `${fixture.as_of}T13:00`,
    records: [...records, ...state.records],
    meetings: [...meetings, ...state.meetings],
    contacts: [...new Set([...state.contacts, ...records.map((record) => record.customer)])],
    done: [...new Set([...state.done, ...fixture.actions.filter((action) => action.status === "done").map((action) => action.evidence.interaction_id)])],
    confirmed: [...new Set([...state.confirmed, ...meetings.map((meeting) => meeting.actionRecordId)])],
  };
}
