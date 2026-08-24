import { PageHeader } from "@/components/PageHeader";

interface Props {
  title: string;
  description: string;
  bullets?: string[];
}

export function PlaceholderTab({ title, description, bullets }: Props) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <div className="rounded-lg border border-dashed bg-muted/40 p-8 text-sm text-muted-foreground">
        <p className="mb-3 font-medium text-foreground">Not yet implemented.</p>
        <p className="mb-3">
          Schema is in place. Wire data sources + queries to populate this tab.
        </p>
        {bullets && (
          <ul className="list-disc space-y-1 pl-5">
            {bullets.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
