import { Card, PageTitle } from "@/components/ui";
import { NewRequisition } from "../RequisitionForms";

export const metadata = { title: "New purchase request" };

export default function NewRequisitionPage() {
  return (
    <>
      <PageTitle title="New purchase request" />
      <Card className="max-w-[900px]" label="New requisition">
        <NewRequisition />
      </Card>
    </>
  );
}
