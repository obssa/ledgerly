import { Card, PageTitle } from "@/components/ui";
import { FormValue } from "@/components/entry/FormValue";
import { getCustomers } from "@/lib/data";
import { ProjectForm } from "../ProjectForm";

export const metadata = { title: "New project" };

/** Module 9a: add a project, for a customer or internal. */
export default async function NewProjectPage() {
  const customers = await getCustomers({});

  return (
    <>
      <PageTitle title={<>New project <FormValue name="name" className="font-semibold text-muted" prefix="· " /></>} />
      <Card label="Project">
        <ProjectForm customers={customers.data.map((c) => ({ id: c.id, name: c.name }))} />
      </Card>
    </>
  );
}
