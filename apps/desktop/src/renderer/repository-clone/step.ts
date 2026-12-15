/** One step of the clone dialog: its title, body, actions, and what gets the keyboard. */
export interface Step {
  title: string;
  body: Node[];
  actions: HTMLElement[];
  focus: HTMLElement;
}
