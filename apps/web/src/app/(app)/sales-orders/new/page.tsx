import { NewQuote } from "@/app/(app)/quotes/views";

export const metadata = { title: "New sales order" };

export default async function Page({ searchParams }: PageProps<"/sales-orders/new">) {
  return <NewQuote kind="sales_order" q={await searchParams} />;
}
