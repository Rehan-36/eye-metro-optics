import { Link } from 'react-router-dom';
import { CalendarClock, Layers } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface PhaseRouteShellPageProps {
  title: string;
  phaseLabel: string;
  description: string;
}

export function PhaseRouteShellPage({
  title,
  phaseLabel,
  description,
}: PhaseRouteShellPageProps) {
  return (
    <div className="container-editorial py-16">
      <div className="mx-auto max-w-2xl rounded-3xl border border-ivory-300 bg-white p-8 text-center shadow-subtle sm:p-12">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-bronze-100 text-bronze-700">
          <Layers className="h-6 w-6" />
        </div>
        <Badge tone="bronze">{phaseLabel}</Badge>
        <h1 className="font-display mt-3 text-4xl font-semibold text-charcoal-950">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-charcoal-600">{description}</p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link to="/eyewear">
            <Button>Explore Eyewear Catalogue</Button>
          </Link>
          <Link to="/">
            <Button variant="outline">
              <CalendarClock className="h-4 w-4" />
              Back to Homepage
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
