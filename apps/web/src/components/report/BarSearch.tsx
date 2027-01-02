/**
 * A list's own search at the right end of its toolbar (components/report/ReportBar), inside the toolbar's one form, so
 * it finds within the period and the filter shown. Enter or **Find** runs it. Saved nowhere: it is in the address.
 */
export function BarSearch({ label, value, name = "search" }: { label: string; value?: string; name?: string }) {
  return (
    <span className="ml-auto flex items-center gap-1.5" role="search">
      <label className="sr-only" htmlFor={name}>{label}</label>
      <input className="field !min-h-10 !w-[13rem] !py-1.5 text-[13.5px]" id={name} name={name} type="search" defaultValue={value} maxLength={100} placeholder={label} />
      <button type="submit" className="bar-button font-semibold">Find</button>
    </span>
  );
}
