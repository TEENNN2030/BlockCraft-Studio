import { Cloud, LogOut, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import {
  type Account,
  CloudError,
  createUser,
  listUsers,
  login,
  logout,
  setUserDisabled,
} from "../store/cloudApi.js";
import { flushProject, useProjectStore } from "../store/projectStore.js";
import { Panel } from "./Panel.js";

export function AccountPanel({ onClose }: { onClose: () => void }) {
  const { user, saveStatus } = useProjectStore();
  const [renew, setRenew] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [members, setMembers] = useState<Account[]>([]);
  const [notice, setNotice] = useState("");
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (user?.role !== "admin") return;
    void listUsers(user)
      .then(setMembers)
      .catch((err) => setError(err.message));
  }, [user]);

  async function exit() {
    if (!user) return;
    try {
      await flushProject();
    } catch {
      if (!window.confirm("当前修改尚未保存，退出会丢失这些修改。确定退出吗？")) return;
    }
    try {
      await logout(user);
    } catch (err) {
      if (!(err instanceof CloudError && err.status === 401)) throw err;
    }
    useProjectStore.setState({ saveStatus: "saved" });
    localStorage.setItem("studio-account", "");
    window.location.reload();
  }

  const fields = (creating: boolean) => (
    <>
      <label className="grid gap-1.5">
        用户名
        <input
          className="control"
          value={renew ? user?.username : username}
          autoComplete="username"
          readOnly={renew}
          maxLength={64}
          autoCapitalize="off"
          required
          onChange={(e) => setUsername(e.target.value)}
        />
      </label>
      <label className="grid gap-1.5">
        {creating ? "初始密码" : "密码"}
        <input
          className="control"
          type="password"
          value={password}
          minLength={8}
          maxLength={256}
          autoComplete={creating ? "new-password" : "current-password"}
          placeholder="至少 8 位"
          required
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
    </>
  );
  return (
    <Panel
      title="账号与云端"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {user && !renew ? (
        <div className="space-y-5 p-4">
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
            <strong className="flex items-center gap-2 break-all">
              <Cloud size={18} className="shrink-0 text-emerald-300" />
              {user.username}
            </strong>
            <p className="mt-2 text-xs text-zinc-400">
              {user.role === "admin" ? "网站管理员" : "普通账号"} · 个人云端
            </p>
          </div>
          <div className="flex gap-2">
            {saveStatus === "error" && (
              <button
                type="button"
                disabled={busy}
                className="action primary"
                onClick={() => {
                  setPassword("");
                  setError("");
                  setRenew(true);
                }}
              >
                重新登录
              </button>
            )}
            <button
              type="button"
              className="action flex-1 border border-zinc-700"
              disabled={busy}
              onClick={() => void run(exit)}
            >
              <LogOut size={16} />
              退出登录
            </button>
          </div>
          {user.role === "admin" && (
            <section className="space-y-4 border-t border-zinc-800 pt-5">
              <h3 className="font-semibold">分配账号</h3>
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const member = await createUser(user, username, password);
                    setMembers((list) => [member, ...list]);
                    setUsername("");
                    setPassword("");
                    setNotice("已创建账号 " + member.username + "，请将登录信息交给使用者。");
                  });
                }}
              >
                {fields(true)}
                <button type="submit" className="action primary w-full" disabled={busy}>
                  <UserPlus size={16} />
                  创建普通账号
                </button>
              </form>
              {notice && (
                <p role="status" className="break-all text-sm text-emerald-300">
                  {notice}
                </p>
              )}
              <h3 className="font-semibold">账号列表 · {members.length}</h3>
              <div className="space-y-2">
                {members.map((member) => (
                  <div
                    key={member.id}
                    className="flex min-h-12 items-center gap-2 rounded-lg bg-zinc-950/50 px-3 py-1 text-sm"
                  >
                    <span className="flex-1 truncate">{member.username}</span>
                    <span className="text-xs text-zinc-400">
                      {member.role === "admin" ? "管理员" : member.disabled ? "已停用" : "正常"}
                    </span>
                    {member.role === "member" && (
                      <button
                        type="button"
                        className="action min-h-8 px-2 text-xs"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            const updated = await setUserDisabled(
                              user,
                              member.id,
                              !member.disabled,
                            );
                            setMembers((list) =>
                              list.map((item) => (item.id === updated.id ? updated : item)),
                            );
                          })
                        }
                      >
                        {member.disabled ? "启用" : "停用"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <form
          className="space-y-4 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              if (user) {
                await login(user.username, password);
                await flushProject();
                onClose();
              } else {
                await flushProject();
                const account = await login(username, password);
                localStorage.setItem("studio-account", account.id);
                window.location.reload();
              }
            });
          }}
        >
          <p className="text-sm leading-relaxed text-zinc-400">
            {renew
              ? "请登录原账号以重试保存。"
              : "账号由网站管理员分配。登录后自动保存到个人云端。本机项目保留在当前浏览器，可在项目管理中选择上传。"}
          </p>
          {fields(false)}
          <button type="submit" className="action primary w-full" disabled={busy}>
            {busy ? "登录中…" : "登录"}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="px-4 pb-4 text-red-300">
          {error}
        </p>
      )}
    </Panel>
  );
}
