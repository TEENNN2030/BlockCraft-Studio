import {
  Ellipsis,
  House,
  Images,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Shapes,
  Sparkles,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  type Navigate,
  type WorkspaceId,
  type WorkspaceModule,
  moduleGroups,
} from "../workspace.js";
import { Panel } from "./Panel.js";

interface NavigationProps {
  active?: WorkspaceModule;
  navigate: Navigate;
}

export function Sidebar({ active, navigate, focused }: NavigationProps & { focused: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  const [expandedInEditor, setExpandedInEditor] = useState(false);
  const compact = focused ? !expandedInEditor : collapsed;
  const toggleLabel = compact ? "展开导航" : "折叠导航";
  return (
    <nav
      aria-label="工作台导航"
      className={`studio-sidebar ${compact ? "w-16" : "w-44 lg:w-52"}`}
    >
      <div className="mb-3 flex items-center justify-between px-0.5 pt-1">
        {!compact && (
          <span className="px-2 text-[11px] font-medium tracking-wider text-zinc-500 uppercase">
            工作台
          </span>
        )}
        <button
          type="button"
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-expanded={!compact}
          className="action flex-1 px-2 text-zinc-400 max-w-11"
          onClick={() =>
            focused ? setExpandedInEditor(!expandedInEditor) : setCollapsed(!collapsed)
          }
        >
          {compact ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </div>
      <button
        type="button"
        title="项目概览"
        aria-label="项目概览"
        aria-pressed={!active}
        className={`action nav-item h-11 gap-3 ${compact ? "" : "justify-start"}`}
        onClick={() => navigate("overview")}
      >
        <LayoutDashboard size={18} />
        {!compact && "项目概览"}
      </button>
      {moduleGroups.map((group) => (
        <div key={group.id} className="mt-4 space-y-1 border-t border-ink/6 pt-3">
          {!compact && (
            <h2 className="mb-2 px-3 text-[11px] font-medium tracking-wider text-zinc-500 uppercase">
              {group.label}
            </h2>
          )}
          {group.entries.map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={active?.id === id}
              className={`action nav-item h-11 w-full gap-3 ${compact ? "" : "justify-start"}`}
              onClick={() => navigate(id)}
            >
              <Icon size={18} />
              {!compact && label}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

interface MobileProps extends NavigationProps {
  aiBusy: boolean;
  aiPending: boolean;
  onAssistant: () => void;
  transfers: (close: () => void) => ReactNode;
  appearance?: ReactNode;
}

export function MobileNavigation({
  active,
  navigate,
  aiBusy,
  aiPending,
  onAssistant,
  transfers,
  appearance,
}: MobileProps) {
  const [menu, setMenu] = useState<string | null>(null);
  const group = moduleGroups.find((g) => g.id === menu);
  function open(id: WorkspaceId, create = false) {
    setMenu(null);
    navigate(id, create ? "create" : "list");
  }
  function pick(id: string) {
    const entries = moduleGroups.find((g) => g.id === id)?.entries;
    if (id === "resources" && entries?.length === 1 && entries[0]) open(entries[0].id);
    else setMenu(id);
  }
  const tabs = [
    {
      id: "overview",
      label: "首页",
      icon: House,
      selected: !active,
      click: () => open("overview"),
    },
    {
      id: "content",
      label: "创作",
      icon: Shapes,
      selected: active?.group === "content",
      click: () => pick("content"),
    },
    {
      id: "resources",
      label: "资源",
      icon: Images,
      selected: active?.group === "resources",
      click: () => pick("resources"),
    },
    {
      id: "ai",
      label: aiBusy ? "生成中" : aiPending ? "待确认" : "AI",
      icon: Sparkles,
      selected: false,
      click: onAssistant,
    },
    {
      id: "tools",
      label: "更多",
      icon: Ellipsis,
      selected: active?.group === "tools",
      click: () => pick("tools"),
    },
  ];
  return (
    <>
      <nav
        aria-label="底部导航"
        className="studio-footer grid shrink-0 grid-cols-5 border-t border-ink/8 bg-zinc-900/80 backdrop-blur-xl md:hidden"
      >
        {tabs.map(({ id, label, icon: Icon, selected, click }) => (
          <button
            type="button"
            key={id}
            onClick={click}
            aria-current={selected ? "page" : undefined}
            className={`relative flex flex-col items-center justify-center gap-1 py-2 text-xs transition-colors ${selected ? "font-semibold text-emerald-300" : "text-zinc-400 hover:text-zinc-200"}`}
          >
            {selected && (
              <span className="absolute top-0 h-0.5 w-8 rounded-full bg-emerald-400 shadow-[0_0_10px_#34d399]" />
            )}
            <Icon size={20} strokeWidth={selected ? 2.4 : 1.8} />
            {label}
          </button>
        ))}
      </nav>
      {group && (
        <Panel
          layout="sheet"
          title={menu === "tools" ? "更多" : group.label}
          onClose={() => setMenu(null)}
        >
          <div className="space-y-2 overflow-y-auto p-3">
            {group.entries.map(({ id, icon: Icon, label }) => (
              <div key={id} className="flex gap-2">
                <button
                  type="button"
                  className="action flex-1 justify-start"
                  aria-pressed={active?.id === id}
                  onClick={() => open(id)}
                >
                  <Icon size={18} />
                  {label}
                </button>
                {group.id === "content" && (
                  <button
                    type="button"
                    className="action text-emerald-300"
                    onClick={() => open(id, true)}
                  >
                    <Plus size={17} />
                    新建{label}
                  </button>
                )}
              </div>
            ))}
            {menu === "tools" && (
              <div className="flex flex-col gap-2 border-t border-ink/8 pt-2 [&>button]:justify-start">
                {appearance}
                {transfers(() => setMenu(null))}
              </div>
            )}
          </div>
        </Panel>
      )}
    </>
  );
}
