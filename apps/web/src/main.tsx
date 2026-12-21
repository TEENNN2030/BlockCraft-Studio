import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { logout } from "./store/cloudApi.js";
import { initializeProjects, useProjectStore } from "./store/projectStore.js";
import "./index.css";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

const root = createRoot(rootEl);
void initializeProjects()
  .then(() =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  )
  .catch((error) => {
    const user = useProjectStore.getState().user;
    root.render(
      <div className="studio items-center justify-center p-5">
        <div className="surface max-w-sm space-y-4">
          <h1 className="text-lg font-semibold">无法打开云端项目</h1>
          <p role="alert" className="text-zinc-300">
            {error instanceof Error ? error.message : "请检查网络后重试。"}
          </p>
          <button type="button" className="action primary" onClick={() => window.location.reload()}>
            重试
          </button>
          {user && (
            <button
              type="button"
              className="action"
              onClick={() => {
                void logout(user)
                  .then(() => window.location.reload())
                  .catch((err) => window.alert(err.message));
              }}
            >
              退出登录
            </button>
          )}
        </div>
      </div>,
    );
  });
