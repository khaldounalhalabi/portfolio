import { Panel, muted } from "./view";

export default function LoadingAcquisition() {
  return (
    <div className="px-4 lg:px-6">
      <Panel title="Acquisition">
        <p role="status" className={muted}>
          Loading acquisition records…
        </p>
      </Panel>
    </div>
  );
}
