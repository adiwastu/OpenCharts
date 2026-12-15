import { ForexFactoryNews } from "../../components/ForexFactoryNews.tsx";

/** ForexFactory calendar sized for the right-hand panel. */
export function NewsSidePanel() {
  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <ForexFactoryNews compact />
    </div>
  );
}
