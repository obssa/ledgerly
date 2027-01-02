import { NewQuote } from "@/app/(app)/quotes/views";

export const metadata = { title: "New quote" };

export default async function Page({ searchParams }: PageProps<"/quotes/new">) {
  return <NewQuote kind="quote" q={await searchParams} />;
}
