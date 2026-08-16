"use client";

import { FormEvent, PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from "react";

export type OntologyStatus = "normal" | "watch" | "elevated" | "critical" | "unknown";

export type OntologyObject = {
  id: string;
  type: string;
  label: string;
  metric: string;
  status: OntologyStatus;
  freshness: string;
  source: string;
  fields: Array<{ label: string; value: string }>;
};

export type OntologyRelation = {
  id: string;
  from: string;
  to: string;
  verb: string;
  status: OntologyStatus;
};

export type OntologyRecommendation = {
  id: string;
  priority: "Observe" | "Review" | "Prepare";
  title: string;
  rationale: string;
  evidence: string[];
};

type Position = { x: number; y: number };

const nodePositions: Record<string, Position> = {
  weather: { x: 10, y: 17 },
  alert: { x: 10, y: 39 },
  history: { x: 10, y: 62 },
  base: { x: 10, y: 84 },
  area: { x: 38, y: 30 },
  hospital: { x: 38, y: 73 },
  demand: { x: 65, y: 50 },
};

const customSlots: Position[] = [
  { x: 52, y: 15 },
  { x: 52, y: 87 },
  { x: 76, y: 14 },
  { x: 76, y: 88 },
];

function statusLabel(status: OntologyStatus): string {
  if (status === "critical") return "Critical";
  if (status === "elevated") return "Elevated";
  if (status === "watch") return "Watch";
  if (status === "normal") return "Normal";
  return "Pending";
}

function pathBetween(from: Position, to: Position): string {
  const fromX = from.x * 12;
  const fromY = from.y * 5.8;
  const toX = to.x * 12;
  const toY = to.y * 5.8;
  const direction = toX >= fromX ? 1 : -1;
  const startX = fromX + 72 * direction;
  const endX = toX - 72 * direction;
  const midpoint = (startX + endX) / 2;
  return `M ${startX} ${fromY} C ${midpoint} ${fromY} ${midpoint} ${toY} ${endX} ${toY}`;
}

function relationPhrase(relation: OntologyRelation, selectedId: string): string {
  if (relation.from === selectedId) return relation.verb;
  const inverse: Record<string, string> = {
    conditions: "conditioned by",
    affects: "affected by",
    drives: "driven by",
    covers: "covered by",
    "routes to": "receives route from",
    informs: "informed by",
    supports: "supported by",
  };
  return inverse[relation.verb] ?? `linked by ${relation.verb}`;
}

export default function OntologyWorkspace({
  objects,
  relations,
  recommendations,
  locationLabel,
  onOpenMap,
  onAskAgent,
}: {
  objects: OntologyObject[];
  relations: OntologyRelation[];
  recommendations: OntologyRecommendation[];
  locationLabel: string;
  onOpenMap: () => void;
  onAskAgent: (question: string) => void;
}) {
  const [workspaceObjects, setWorkspaceObjects] = useState<OntologyObject[]>(objects);
  const [workspaceRelations, setWorkspaceRelations] = useState<OntologyRelation[]>(relations);
  const [positions, setPositions] = useState<Record<string, Position>>(nodePositions);
  const [selectedId, setSelectedId] = useState<string>("area");
  const [composerOpen, setComposerOpen] = useState(false);
  const [newType, setNewType] = useState("Operational Note");
  const [newLabel, setNewLabel] = useState("");
  const [newMetric, setNewMetric] = useState("Review");
  const [connectMode, setConnectMode] = useState(false);
  const [connectSource, setConnectSource] = useState<string | null>(null);
  const [relationVerb, setRelationVerb] = useState("informs");
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState({ type: "", label: "", metric: "", status: "watch" as OntologyStatus });
  const [completedActions, setCompletedActions] = useState<string[]>([]);
  const [customTasks, setCustomTasks] = useState<OntologyRecommendation[]>([]);
  const [taskComposerOpen, setTaskComposerOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskRationale, setTaskRationale] = useState("");
  const [taskPriority, setTaskPriority] = useState<OntologyRecommendation["priority"]>("Review");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setWorkspaceObjects((current) => {
      const customObjects = current.filter((object) => object.id.startsWith("custom-"));
      return [...objects, ...customObjects];
    });
    setWorkspaceRelations((current) => {
      const customRelations = current.filter((relation) => relation.id.startsWith("custom-"));
      return [...relations, ...customRelations];
    });
  }, [objects, relations]);

  const selected = workspaceObjects.find((object) => object.id === selectedId) ?? workspaceObjects[0];
  const selectedRelations = useMemo(
    () => workspaceRelations.filter((relation) => relation.from === selected?.id || relation.to === selected?.id),
    [workspaceRelations, selected?.id],
  );
  const resolvedPositions = useMemo(() => {
    const next = { ...nodePositions, ...positions };
    workspaceObjects.forEach((object, index) => {
      if (!next[object.id]) next[object.id] = customSlots[index % customSlots.length];
    });
    return next;
  }, [positions, workspaceObjects]);

  useEffect(() => {
    if (!workspaceObjects.some((object) => object.id === selectedId) && workspaceObjects[0]) {
      setSelectedId(workspaceObjects[0].id);
    }
  }, [workspaceObjects, selectedId]);

  useEffect(() => {
    if (!selected) return;
    setEditDraft({ type: selected.type, label: selected.label, metric: selected.metric, status: selected.status });
    setEditing(false);
  }, [selected?.id]);

  const criticalCount = workspaceObjects.filter((object) => object.status === "critical" || object.status === "elevated").length;
  const customCount = workspaceObjects.filter((object) => object.id.startsWith("custom-")).length;
  const allTasks = [...recommendations, ...customTasks];
  const openTasks = allTasks.filter((task) => !completedActions.includes(task.id));
  const archivedTasks = allTasks.filter((task) => completedActions.includes(task.id));
  const openActionCount = openTasks.length;

  function handleObjectSelect(id: string) {
    if (!connectMode) {
      setSelectedId(id);
      return;
    }
    if (!connectSource || connectSource === id) {
      setConnectSource(id);
      setSelectedId(id);
      return;
    }
    const verb = relationVerb.trim() || "informs";
    const alreadyConnected = workspaceRelations.some((relation) => relation.from === connectSource && relation.to === id && relation.verb === verb);
    if (!alreadyConnected) {
      setWorkspaceRelations((current) => [...current, {
        id: `custom-relation-${Date.now()}`,
        from: connectSource,
        to: id,
        verb,
        status: "watch",
      }]);
    }
    setSelectedId(id);
    setConnectMode(false);
    setConnectSource(null);
  }

  function startDrag(event: ReactPointerEvent<HTMLSpanElement>, id: string) {
    event.preventDefault();
    event.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    setSelectedId(id);

    const move = (moveEvent: PointerEvent) => {
      const x = Math.max(7, Math.min(93, ((moveEvent.clientX - rect.left) / rect.width) * 100));
      const y = Math.max(12, Math.min(90, ((moveEvent.clientY - rect.top) / rect.height) * 100));
      setPositions((current) => ({ ...current, [id]: { x, y } }));
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  function addObject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newLabel.trim() || customCount >= customSlots.length) return;
    const id = `custom-${Date.now()}`;
    const position = customSlots[customCount];
    const object: OntologyObject = {
      id,
      type: newType.trim() || "Operational Note",
      label: newLabel.trim(),
      metric: newMetric.trim() || "Review",
      status: "watch",
      freshness: "Created during this base session",
      source: "Operator-added context",
      fields: [
        { label: "Owner", value: "Current base session" },
        { label: "Scope", value: locationLabel },
      ],
    };
    setWorkspaceObjects((current) => [...current, object]);
    setPositions((current) => ({ ...current, [id]: position }));
    setSelectedId(id);
    setNewLabel("");
    setNewMetric("Review");
    setComposerOpen(false);
  }

  function saveObject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !editDraft.label.trim()) return;
    setWorkspaceObjects((current) => current.map((object) => object.id === selected.id ? {
      ...object,
      type: editDraft.type.trim() || object.type,
      label: editDraft.label.trim(),
      metric: editDraft.metric.trim() || object.metric,
      status: editDraft.status,
    } : object));
    setEditing(false);
  }

  function deleteSelectedObject() {
    if (!selected?.id.startsWith("custom-")) return;
    setWorkspaceObjects((current) => current.filter((object) => object.id !== selected.id));
    setWorkspaceRelations((current) => current.filter((relation) => relation.from !== selected.id && relation.to !== selected.id));
    setSelectedId("area");
  }

  function removeRelation(relationId: string) {
    if (!relationId.startsWith("custom-")) return;
    setWorkspaceRelations((current) => current.filter((relation) => relation.id !== relationId));
  }

  function toggleAction(actionId: string) {
    setCompletedActions((current) => current.includes(actionId) ? current.filter((id) => id !== actionId) : [...current, actionId]);
  }

  function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskTitle.trim()) return;
    setCustomTasks((current) => [...current, {
      id: `custom-task-${Date.now()}`,
      priority: taskPriority,
      title: taskTitle.trim(),
      rationale: taskRationale.trim() || "Operator-created task for this base session.",
      evidence: ["Operator-created task", locationLabel],
    }]);
    setTaskTitle("");
    setTaskRationale("");
    setTaskPriority("Review");
    setTaskComposerOpen(false);
  }

  function resetSessionEdits() {
    setWorkspaceObjects(objects);
    setWorkspaceRelations(relations);
    setPositions(nodePositions);
    setSelectedId("area");
    setConnectMode(false);
    setConnectSource(null);
    setComposerOpen(false);
  }

  return (
    <section className="ontology-section" aria-label="CodeRed operational ontology">
      <header className="ontology-titlebar">
        <div>
          <span>CODERED ONTOLOGY / DECISION LAYER</span>
          <h2>Base operations ontology</h2>
          <p>Inspect live objects, add operational context, and connect evidence to reviewable actions for {locationLabel}.</p>
        </div>
        <div className="ontology-live-state"><i /><span>MODEL SYNCHRONIZED</span><strong>{workspaceObjects.length} objects · {workspaceRelations.length} relations</strong></div>
      </header>

      <div className="ontology-command-strip" aria-label="Ontology command summary">
        <article><span>OBJECT IN CONTEXT</span><strong>{selected?.type ?? "Loading"}</strong><p>{selected?.label ?? locationLabel}</p></article>
        <article><span>RELATIONSHIP EDGES</span><strong>{selectedRelations.length}</strong><p>Direct semantic connections</p></article>
        <article><span>REVIEW SIGNALS</span><strong className={criticalCount ? "alert" : ""}>{criticalCount}</strong><p>Objects requiring attention</p></article>
        <article><span>OPEN TASKS</span><strong>{openActionCount}</strong><p>{archivedTasks.length} archived</p></article>
      </div>

      <div className="ontology-main-grid">
        <div className="ontology-canvas" aria-label="Interactive heat-response object graph">
          <div className="ontology-canvas-head">
            <div><span>OPERATIONAL LINEAGE</span><strong>Source objects → resolved context → decision object → bounded actions</strong></div>
            <div className="ontology-key"><i className="normal" /> Normal <i className="watch" /> Watch <i className="elevated" /> Elevated</div>
          </div>
          <div className="ontology-builder-toolbar" aria-label="Ontology editing tools">
            <button type="button" className="primary" onClick={() => setComposerOpen((open) => !open)} disabled={customCount >= customSlots.length}><i />{customCount >= customSlots.length ? "Card limit reached" : "Add object"}</button>
            <button type="button" className={connectMode ? "active" : ""} onClick={() => { setConnectMode((active) => !active); setConnectSource(null); }}>{connectMode ? (connectSource ? "Select destination" : "Select source") : "Connect objects"}</button>
            <label>RELATIONSHIP<input value={relationVerb} onChange={(event) => setRelationVerb(event.target.value)} placeholder="informs" /></label>
            <span>{connectMode ? "Select two cards to create a directional relationship." : "Session edits are local and do not change official source data."}</span>
            {(customCount > 0 || workspaceRelations.some((relation) => relation.id.startsWith("custom-"))) && <button type="button" className="reset" onClick={resetSessionEdits}>Reset edits</button>}
          </div>
          {composerOpen && <form className="ontology-card-composer" onSubmit={addObject}>
            <label>OBJECT TYPE<select value={newType} onChange={(event) => setNewType(event.target.value)}><option>Operational Note</option><option>Resource</option><option>Constraint</option><option>Response Task</option></select></label>
            <label>CARD TITLE<input autoFocus value={newLabel} onChange={(event) => setNewLabel(event.target.value)} placeholder="Example: Cooling bus requested" /></label>
            <label>PRIMARY VALUE<input value={newMetric} onChange={(event) => setNewMetric(event.target.value)} placeholder="Review" /></label>
            <button type="submit" disabled={!newLabel.trim()}>Create card</button>
            <button type="button" onClick={() => setComposerOpen(false)}>Cancel</button>
          </form>}
          <div className="ontology-stage ontology-lineage-stage" ref={stageRef}>
            <div className="ontology-lane-label source">SOURCE OBJECTS</div>
            <div className="ontology-lane-label context">RESOLVED CONTEXT</div>
            <div className="ontology-lane-label decision">DECISION OBJECT</div>
            <div className="ontology-lane-label action">RECOMMENDED ACTIONS</div>
            <svg className="ontology-links" viewBox="0 0 1200 580" preserveAspectRatio="none" aria-hidden="true">
              <defs><marker id="ontology-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>
              {workspaceRelations.map((relation) => {
                const from = resolvedPositions[relation.from];
                const to = resolvedPositions[relation.to];
                if (!from || !to) return null;
                const midpointX = ((from.x + to.x) / 2) * 12;
                const midpointY = ((from.y + to.y) / 2) * 5.8;
                return <g key={relation.id} className={`relation ${relation.status} ${relation.id.startsWith("custom-") ? "custom" : ""}`}><path d={pathBetween(from, to)} markerEnd="url(#ontology-arrow)" /><circle cx={midpointX} cy={midpointY} r="4" /></g>;
              })}
              {openTasks.slice(0, 4).map((recommendation, index) => {
                const target = { x: 89, y: 18 + index * 22 };
                return <g key={`${recommendation.id}-edge`} className={`relation action-edge ${recommendation.priority.toLowerCase()}`}><path d={pathBetween(resolvedPositions.demand, target)} markerEnd="url(#ontology-arrow)" /></g>;
              })}
            </svg>
            {workspaceObjects.map((object) => {
              const position = resolvedPositions[object.id];
              const isCustom = object.id.startsWith("custom-");
              return (
                <button
                  type="button"
                  key={object.id}
                  className={`ontology-node ${isCustom ? "custom" : object.id} ${object.status} ${selected?.id === object.id ? "selected" : ""} ${connectSource === object.id ? "connection-source" : ""}`}
                  style={{ left: `${position.x}%`, top: `${position.y}%` }}
                  onClick={() => handleObjectSelect(object.id)}
                  aria-pressed={selected?.id === object.id}
                >
                  <span><i />{object.type}{isCustom && <em>SESSION</em>}</span>
                  <strong>{object.label}</strong>
                  <b>{object.metric}</b>
                  <small>{connectSource === object.id ? "Connection source" : statusLabel(object.status)}</small>
                  <span className="ontology-drag-handle" title="Drag card" onPointerDown={(event) => startDrag(event, object.id)} aria-hidden="true"><i /><i /><i /></span>
                </button>
              );
            })}
            {openTasks.slice(0, 4).map((recommendation, index) => {
              return <button
                type="button"
                key={`${recommendation.id}-node`}
                className={`ontology-action-node ${recommendation.priority.toLowerCase()}`}
                style={{ top: `${18 + index * 22}%` }}
                onClick={() => onAskAgent(`Review the operational action: ${recommendation.title}. Explain its evidence, limitations, and what a supervisor should verify.`)}
              >
                <span>{recommendation.priority.toUpperCase()}</span>
                <strong>{recommendation.title}</strong>
                <small>{recommendation.evidence[0] ?? "Evidence-linked recommendation"}</small>
                <b>REVIEW →</b>
              </button>;
            })}
          </div>
          <footer><span>ADD, EDIT, OR CONNECT SESSION OBJECTS; LIVE SOURCE OBJECTS REMAIN TRACEABLE</span><b>Human-in-the-loop · No autonomous dispatch</b></footer>
        </div>

        <aside className="ontology-inspector">
          <header><span>OBJECT INSPECTOR</span><i className={selected?.status ?? "unknown"}>{statusLabel(selected?.status ?? "unknown")}</i></header>
          {selected && <>
            <div className="inspector-edit-controls"><button type="button" onClick={() => setEditing((active) => !active)}>{editing ? "Cancel edit" : "Edit card"}</button>{selected.id.startsWith("custom-") && <button type="button" className="delete" onClick={deleteSelectedObject}>Delete</button>}</div>
            {editing ? <form className="inspector-edit-form" onSubmit={saveObject}>
              <label>OBJECT TYPE<input value={editDraft.type} onChange={(event) => setEditDraft((draft) => ({ ...draft, type: event.target.value }))} /></label>
              <label>CARD TITLE<input value={editDraft.label} onChange={(event) => setEditDraft((draft) => ({ ...draft, label: event.target.value }))} /></label>
              <label>PRIMARY VALUE<input value={editDraft.metric} onChange={(event) => setEditDraft((draft) => ({ ...draft, metric: event.target.value }))} /></label>
              <label>STATUS<select value={editDraft.status} onChange={(event) => setEditDraft((draft) => ({ ...draft, status: event.target.value as OntologyStatus }))}><option value="normal">Normal</option><option value="watch">Watch</option><option value="elevated">Elevated</option><option value="critical">Critical</option><option value="unknown">Pending</option></select></label>
              <button type="submit">Save changes</button>
              <small>Edits remain in this browser session and do not overwrite public data.</small>
            </form> : <>
              <div className="inspector-identity"><small>{selected.type.toUpperCase()}</small><h3>{selected.label}</h3><strong>{selected.metric}</strong></div>
              <dl>{selected.fields.map((field) => <div key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl>
            </>}
            <div className="inspector-relations"><span>RELATIONSHIPS</span>{selectedRelations.length ? selectedRelations.map((relation) => {
              const otherId = relation.from === selected.id ? relation.to : relation.from;
              const other = workspaceObjects.find((object) => object.id === otherId);
              return <div className="inspector-relation-row" key={relation.id}><button type="button" onClick={() => setSelectedId(otherId)}><i className={relation.status} /><span><b>{relationPhrase(relation, selected.id)}</b><small>{other?.label ?? otherId}</small></span><em>→</em></button>{relation.id.startsWith("custom-") && <button type="button" className="remove-relation" onClick={() => removeRelation(relation.id)} aria-label={`Remove ${relation.verb} relationship`}>×</button>}</div>;
            }) : <small className="empty-relations">No direct relationships yet. Use Connect objects to add one.</small>}</div>
            <div className="inspector-provenance"><span>PROVENANCE</span><strong>{selected.source}</strong><small>{selected.freshness}</small></div>
            <div className="inspector-actions"><button type="button" onClick={onOpenMap}>Open on map</button><button type="button" onClick={() => onAskAgent(`Explain the ${selected.type.toLowerCase()} object for ${selected.label} and why it matters operationally.`)}>Ask agent</button></div>
          </>}
        </aside>
      </div>

      <div className="decision-pipeline" aria-label="Decision pipeline">
        {[
          ["01", "Detect", "NWS and public feeds"],
          ["02", "Resolve", "Link signals to place"],
          ["03", "Assess", "Blend demand and vulnerability"],
          ["04", "Recommend", "Generate bounded actions"],
          ["05", "Confirm", "EMS supervisor decides"],
        ].map(([number, title, detail], index) => <article key={number}><i>{number}</i><div><strong>{title}</strong><span>{detail}</span></div>{index < 4 && <b>→</b>}</article>)}
      </div>

      <section className="ontology-action-section">
        <header>
          <div><span>HUMAN-IN-THE-LOOP ACTION QUEUE</span><h3>Open operational tasks</h3></div>
          <small>Recommended and operator-created tasks remain advisory until confirmed by authorized EMS personnel.</small>
          <div className="task-queue-controls"><button type="button" onClick={() => setTaskComposerOpen((open) => !open)}>Add task</button><button type="button" onClick={() => setArchiveOpen(true)} disabled={!archivedTasks.length}>Archived <b>{archivedTasks.length}</b></button></div>
        </header>
        {taskComposerOpen && <form className="task-composer" onSubmit={addTask}>
          <label>TASK TITLE<input autoFocus value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="Example: Confirm hydration unit staffing" /></label>
          <label>DETAILS<input value={taskRationale} onChange={(event) => setTaskRationale(event.target.value)} placeholder="What should the supervisor review?" /></label>
          <label>PRIORITY<select value={taskPriority} onChange={(event) => setTaskPriority(event.target.value as OntologyRecommendation["priority"])}><option>Observe</option><option>Review</option><option>Prepare</option></select></label>
          <button type="submit" disabled={!taskTitle.trim()}>Create task</button>
          <button type="button" onClick={() => setTaskComposerOpen(false)}>Cancel</button>
        </form>}
        {openTasks.length ? <div className="ontology-actions-grid">
          {openTasks.map((task, index) => <article key={task.id} className={task.priority.toLowerCase()}>
            <div><i>{String(index + 1).padStart(2, "0")}</i><span>{task.id.startsWith("custom-task-") ? "OPERATOR TASK" : task.priority.toUpperCase()}</span></div>
            <h4>{task.title}</h4>
            <p>{task.rationale}</p>
            <div>{task.evidence.map((evidence) => <small key={`${task.id}-${evidence}`}>{evidence}</small>)}</div>
            <div className="ontology-task-actions"><button type="button" className="complete-task" onClick={() => toggleAction(task.id)}>Mark complete</button><button type="button" onClick={() => onAskAgent(`Explain this operational task: ${task.title}. Include the evidence and limitations.`)}>Review with agent</button></div>
          </article>)}
        </div> : <div className="empty-task-queue"><i /><strong>All tasks are complete</strong><span>Completed work is available in Archived tasks.</span></div>}
        {archiveOpen && <div className="task-archive-backdrop" role="presentation">
          <section className="task-archive-modal" role="dialog" aria-modal="true" aria-label="Archived tasks">
            <header><div><span>COMPLETED TASKS</span><h3>Archived tasks</h3></div><button type="button" onClick={() => setArchiveOpen(false)} aria-label="Close archived tasks">×</button></header>
            <div>{archivedTasks.length ? archivedTasks.map((task) => <article key={`${task.id}-archive`}><i>✓</i><div><span>{task.priority.toUpperCase()}</span><strong>{task.title}</strong><small>{task.rationale}</small></div><button type="button" onClick={() => toggleAction(task.id)}>Reopen</button></article>) : <p>No completed tasks are currently archived.</p>}</div>
            <footer><span>{archivedTasks.length} completed during this session</span><button type="button" onClick={() => setArchiveOpen(false)}>Done</button></footer>
          </section>
        </div>}
      </section>

      <section className="ontology-registry">
        <header><div><span>ONTOLOGY REGISTRY</span><h3>Shared operational vocabulary</h3></div><small>Every metric remains connected to a typed object, relationship, source, and freshness state.</small></header>
        <div className="registry-table" role="table" aria-label="Ontology object registry">
          <div className="registry-row header" role="row"><span>Object type</span><span>Current instance</span><span>Status</span><span>Source</span><span>Freshness</span></div>
          {workspaceObjects.map((object) => <button type="button" className="registry-row" role="row" key={`${object.id}-registry`} onClick={() => { setSelectedId(object.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}><span>{object.type}</span><strong>{object.label}</strong><i className={object.status}>{statusLabel(object.status)}</i><span>{object.source}</span><small>{object.freshness}</small></button>)}
        </div>
      </section>
    </section>
  );
}
