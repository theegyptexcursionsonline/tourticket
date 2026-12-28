/** @jest-environment jsdom */
import { beginWrite, watchPresses, watchRequests } from "@/lib/one-press";

/** One press, one request (28 Dec 2026, #3342): the rule every button of the staff area has. */
let off: () => void;
beforeEach(() => { document.body.innerHTML = ""; off = watchPresses(); });
afterEach(() => off());

function button(label = "Start Practice") {
  const element = document.createElement("button");
  element.textContent = label;
  document.body.append(element);
  return element;
}

test("a second press while the first is being answered does nothing; afterwards the button works again", () => {
  const start = button();
  const answers: Array<() => void> = [];
  let sent = 0;
  start.addEventListener("click", () => { sent += 1; answers.push(beginWrite()); });
  start.click(); start.click(); start.click();
  expect(sent).toBe(1);
  expect(start.getAttribute("aria-busy")).toBe("true");
  answers[0]();
  expect(start.hasAttribute("aria-busy")).toBe(false);
  start.click();
  expect(sent).toBe(2);
});

test("another button works meanwhile", () => {
  const first = button("Remove Sara"), second = button("Remove Omar");
  let sent = 0;
  for (const element of [first, second]) element.addEventListener("click", () => { sent += 1; beginWrite(); });
  first.click(); second.click();
  expect(sent).toBe(2);
});

test("Enter pressed twice in a field, and a form sent twice, send once", () => {
  document.body.innerHTML = '<form><input name="domain"><button>Add</button></form>';
  const form = document.querySelector("form")!, field = document.querySelector("input")!;
  let fromField = 0, fromForm = 0;
  field.addEventListener("keydown", () => { fromField += 1; beginWrite(); });
  const enter = () => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  enter(); enter();
  expect(fromField).toBe(1);
  form.addEventListener("submit", (event) => { event.preventDefault(); fromForm += 1; beginWrite(); });
  const send = () => form.dispatchEvent(Object.assign(new Event("submit", { bubbles: true, cancelable: true }), { submitter: document.querySelector("button") }));
  send(); send();
  expect(fromForm).toBe(1);
});

test("a button that became another action (Send, then Stop) still works", () => {
  const send = button("Send");
  const did: string[] = [];
  send.addEventListener("click", () => { did.push(send.textContent!); if (send.textContent === "Send") { beginWrite(); send.textContent = "Stop"; } });
  send.click(); send.click();
  expect(did).toEqual(["Send", "Stop"]);
});

test("a press that only reads or opens something never locks the button", () => {
  const refresh = button("Refresh");
  let pressed = 0;
  refresh.addEventListener("click", () => { pressed += 1; });
  refresh.click(); refresh.click();
  expect(pressed).toBe(2);
});

test("a request that changes something holds the button until it is answered; one that reads does not", async () => {
  const original = window.fetch;
  window.fetch = jest.fn(() => new Promise((resolve) => setTimeout(() => resolve({ ok: true } as Response), 30))) as unknown as typeof fetch;
  const stop = watchRequests();
  const press = async (method: string) => {
    const element = button("Remove");
    let sent = 0;
    let last: Promise<unknown> = Promise.resolve();
    element.addEventListener("click", () => { sent += 1; last = window.fetch("/api/admin/discounts/1", { method }); });
    element.click(); element.click();
    await new Promise((done) => setTimeout(done, 5));
    element.click();
    const during = sent;
    await last;
    element.click();
    await last;
    return [during, sent];
  };
  expect(await press("DELETE")).toEqual([1, 2]);
  expect(await press("GET")).toEqual([3, 4]);
  stop();
  window.fetch = original;
});

describe("a chat box, while the first message is being answered", () => {
  function chat() {
    document.body.innerHTML = '<div><input placeholder="Message"><button>Send</button></div>';
    const field = document.querySelector("input")!, send = document.querySelector("button")!;
    const sent: string[] = [];
    // As the screens do it: empty is ignored, the box is emptied, then the request leaves.
    const go = () => { if (!field.value.trim()) return; sent.push(field.value); field.value = ""; beginWrite(); };
    field.addEventListener("keydown", (event) => { if (event.key === "Enter") go(); });
    send.addEventListener("click", go);
    const enter = () => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    return { field, send, sent, enter };
  }

  test("a second message is sent, by Enter and by the button", () => {
    const { field, send, sent, enter } = chat();
    field.value = "Hello"; enter(); enter();
    field.value = "One more thing"; enter(); enter();
    expect(sent).toEqual(["Hello", "One more thing"]);
    field.value = "And a third"; send.click(); send.click();
    field.value = "And a fourth"; send.click();
    expect(sent).toEqual(["Hello", "One more thing", "And a third", "And a fourth"]);
  });

  test("the same text again, still in the box, is the same press", () => {
    document.body.innerHTML = '<input value="example.com">';
    const field = document.querySelector("input")!;
    let sent = 0;
    field.addEventListener("keydown", () => { sent += 1; beginWrite(); });
    const enter = () => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    enter(); enter();
    expect(sent).toBe(1);
    field.value = "example.org"; enter(); enter();
    expect(sent).toBe(2);
  });
});
