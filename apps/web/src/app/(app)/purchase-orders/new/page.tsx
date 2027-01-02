import { NewPurchaseOrder } from "../views";

export const metadata = { title: "New purchase order" };

export default async function Page({ searchParams }: PageProps<"/purchase-orders/new">) {
  return <NewPurchaseOrder q={await searchParams} />;
}
