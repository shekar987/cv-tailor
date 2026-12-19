import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";

export default function EmptyApplications() {
  return (
          <Card variant="dashed">
            <EmptyState
              icon={
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M3 10h18M9 4v16" />
                </svg>
              }
              title="No applications yet"
              actions={
                <Button href="/app">Tailor your first CV</Button>
              }
            >
              Paste a job description to tailor your CV. Click <strong>Applied</strong> and it will appear here.
            </EmptyState>
          </Card>
  );
}
