import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import { AlertIcon } from "@/components/ui/icons";

export default function NotFound() {
  return (
    <EmptyState
      icon={<AlertIcon className="h-5 w-5" />}
      title="That page is not here"
      description="The source, batch or video you are looking for may have been deleted."
      action={
        <Button variant="primary" href="/">
          Start with a new source
        </Button>
      }
    />
  );
}
