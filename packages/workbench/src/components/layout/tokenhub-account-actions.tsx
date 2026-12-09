import { applicationActions } from "@infinite-canvas/plugin-sdk/builtin";
import { LogOut, UserRound } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { CSSProperties } from "react";

import { canvasThemes } from "@workbench/lib/canvas-theme";
import { builtinPlugin } from "@workbench/lib/plugins/registry";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { logoutSub2Api } from "@workbench/tokenhub/session";
import { TOKENHUB_ACCOUNT_URL } from "@workbench/tokenhub/sub2api";
import { useUserStore } from "@workbench/tokenhub/use-user-store";
import { registerBuiltinApplicationActions } from "./builtin-application-actions";

/** Tokenhub 版状态栏不展示的内置按钮。 */
const HIDDEN_ACTIONS = new Set(["builtin:docs", "builtin:version", "builtin:github"]);

let registered = false;
/** 纯 Web 状态栏：隐藏文档、版本与 GitHub，并在末尾追加账户菜单。须在内置状态栏按钮之后登记，才能拿到内置项。 */
export function registerTokenhubAccountActions() {
    if (registered) return;
    registered = true;
    registerBuiltinApplicationActions();
    builtinPlugin.extensions.contribute(applicationActions, {
        id: "builtin:tokenhub-account",
        value: {
            transform: ({ target, items }) => {
                if (target.region !== "status") return [...items];
                const style = target.variant === "canvas" ? { color: canvasThemes[useThemeStore.getState().theme].node.text } : undefined;
                return [
                    ...items.filter((item) => !HIDDEN_ACTIONS.has(item.id)),
                    { id: "builtin:tokenhub-account", type: "content", title: "账户", content: <AccountMenu style={style} /> },
                ];
            },
        },
    });
}

function AccountMenu({ style }: { style?: CSSProperties }) {
    const user = useUserStore((state) => state.user);
    if (!user) return null;
    const name = user.username || user.email || String(user.id);
    const itemClass = "flex cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm outline-none data-highlighted:bg-accent";
    return <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
            <button type="button" aria-label="账户" title={user.email || name} style={style}
                className="inline-flex max-w-36 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-stone-600 transition hover:bg-black/5 hover:text-stone-950 dark:text-stone-300 dark:hover:bg-white/10 dark:hover:text-white">
                {user.avatar_url ? <img src={user.avatar_url} alt="" className="size-6 shrink-0 rounded-full object-cover" /> : <span className="grid size-6 shrink-0 place-items-center rounded-full bg-black/5 dark:bg-white/10"><UserRound className="size-3.5" /></span>}
                <span className="hidden max-w-24 truncate sm:inline">{name}</span>
            </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={4} className="workbench-dialog z-[1000] min-w-44 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg">
                <div className="px-2.5 py-1.5">
                    <div className="truncate text-sm font-medium">{name}</div>
                    <div className="truncate text-xs text-muted-foreground">{user.email || `ID: ${user.id}`}</div>
                </div>
                <DropdownMenu.Separator className="my-1 h-px bg-border" />
                <DropdownMenu.Item className={itemClass} onSelect={() => window.open(TOKENHUB_ACCOUNT_URL, "_blank", "noopener,noreferrer")}><UserRound className="size-4" />打开账户中心</DropdownMenu.Item>
                <DropdownMenu.Item className={itemClass} onSelect={logoutSub2Api}><LogOut className="size-4" />退出登录</DropdownMenu.Item>
            </DropdownMenu.Content>
        </DropdownMenu.Portal>
    </DropdownMenu.Root>;
}
