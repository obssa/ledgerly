/**
 * The form's data with the button that sent it, as `new FormData(form, submitter)` gives in current browsers. Older
 * ones (Safari before 16.4, Chrome before 112, Firefox before 111) ignore the second argument, and a button's
 * name and value ("Save and send", "Save as draft") would be lost: it is added here when missing.
 */
export function formDataOf(form: HTMLFormElement, submitter: Element | null | undefined): FormData {
  let data: FormData;
  try {
    data = new FormData(form, submitter instanceof HTMLElement ? submitter : undefined);
  } catch {
    data = new FormData(form); // a submitter the browser will not take: added by hand below
  }
  if ((submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) && submitter.name && !data.has(submitter.name)) {
    data.append(submitter.name, submitter.value);
  }
  return data;
}
