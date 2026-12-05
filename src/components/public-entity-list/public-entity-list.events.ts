export const listReadEventName = 'list-ready';

export type ListReadyPayload = { name: string };

export class ListReadyEvent extends CustomEvent<ListReadyPayload> {
  constructor(detail: ListReadyPayload) {
    super(listReadEventName, {
      detail,
      bubbles: true,
      composed: true,
    });
  }
}
