import { CaseRoom } from "@/components/CaseRoom";
import { CASE_BLUEPRINTS } from "@/lib/lawSources";

export default function Page() {
  return (
    <main>
      <CaseRoom blueprints={CASE_BLUEPRINTS.map((b) => ({ id: b.id, title: b.title, category: b.category }))} />
    </main>
  );
}
