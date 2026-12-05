import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  Avatar,
  Menu,
  MenuGroup,
  MenuItem,
  MenuPopup,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
  NavigationBar,
  NavigationBarItem,
  NavigationRail,
  NavigationRailItem,
  NavigationRailToggle,
  Typography,
  useAnvil,
} from "anvilui";
import type { ColorModeSetting, MaterialSymbol } from "anvilui";
import { avatarName } from "@/lib/avatar";
import { api } from "@/lib/client";
import type { PublicUser } from "@/lib/users";
import { SettingsDialog } from "./SettingsDialog";
import { UsersDialog } from "./UsersDialog";

const PAGES: { href: string; label: string; icon: MaterialSymbol }[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/transactions", label: "Transactions", icon: "receipt_long" },
  { href: "/accounts", label: "Accounts", icon: "account_balance_wallet" },
  { href: "/tags", label: "Tags", icon: "sell" },
  { href: "/imports", label: "Imports", icon: "history" },
];

const THEMES: { value: ColorModeSetting; label: string; icon: MaterialSymbol }[] = [
  { value: "system", label: "System", icon: "brightness_auto" },
  { value: "light", label: "Light", icon: "light_mode" },
  { value: "dark", label: "Dark", icon: "dark_mode" },
];

/** Whether the current page is this one or under it, like an account's script. */
const isActive = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

/**
 * The layout of every logged-in page: a sidebar, or a bottom bar on small
 * screens, with the pages and the user menu. Stays mounted between pages.
 */
export function AppShell({ user, children }: { user: PublicUser; children: React.ReactNode }) {
  const { pathname } = useRouter();
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [usersOpen, setUsersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Hidden from screen readers, as the buttons it's in are already named after the user.
  const avatar = (
    <Avatar
      name={avatarName(user.username)}
      src={user.avatarUrl ?? undefined}
      size="small"
      aria-hidden
    />
  );

  const menuItems = (
    <UserMenuItems
      isAdmin={user.isAdmin}
      onSettings={() => setSettingsOpen(true)}
      onUsers={() => setUsersOpen(true)}
    />
  );

  return (
    <>
      <div className="app-shell">
        {/* CSS shows either the sidebar or the bottom bar */}
        <NavigationRail
          aria-label="Main"
          expanded={sidebarExpanded}
          onExpandedChange={setSidebarExpanded}
          className="app-sidebar"
        >
          <div className="sidebar-header">
            <NavigationRailToggle aria-label="Toggle sidebar" />
            {sidebarExpanded && (
              <Link href="/" className="sidebar-title">
                <Typography type="h6" as="span">
                  WTFIMMA
                </Typography>
              </Link>
            )}
          </div>
          {PAGES.map(({ href, label, icon }) => (
            <NavigationRailItem
              key={href}
              icon={icon}
              label={label}
              active={isActive(pathname, href)}
              render={<Link href={href} />}
            />
          ))}
          <Menu>
            <MenuTrigger className="user-button sidebar-user" aria-label={user.username}>
              {avatar}
              {sidebarExpanded && <span className="user-name">{user.username}</span>}
            </MenuTrigger>
            <MenuPopup side="right" align="end">
              {menuItems}
            </MenuPopup>
          </Menu>
        </NavigationRail>

        {/* The key starts each page scrolled to the top */}
        <main key={pathname} className="app-main">
          {children}
        </main>

        <NavigationBar aria-label="Main" className="app-bottom-bar">
          {PAGES.map(({ href, label, icon }) => (
            <NavigationBarItem
              key={href}
              icon={icon}
              label={label}
              active={isActive(pathname, href)}
              render={<Link href={href} />}
            />
          ))}
          <Menu>
            <MenuTrigger className="user-button bottom-bar-user" aria-label={user.username}>
              {avatar}
              <span className="user-name">{user.username}</span>
            </MenuTrigger>
            <MenuPopup side="top" align="end">
              {menuItems}
            </MenuPopup>
          </Menu>
        </NavigationBar>
      </div>

      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} user={user} />
      {user.isAdmin && (
        <UsersDialog open={usersOpen} onOpenChange={setUsersOpen} currentUser={user} />
      )}
    </>
  );
}

function UserMenuItems({
  isAdmin,
  onSettings,
  onUsers,
}: {
  isAdmin: boolean;
  onSettings: () => void;
  onUsers: () => void;
}) {
  const router = useRouter();
  const { colorMode, colorModeSetting, setColorMode } = useAnvil();

  async function logOut() {
    await api("/api/auth/logout", "POST");
    await router.replace("/login");
  }

  return (
    <>
      <MenuGroup>
        <MenuItem startIcon="settings" onClick={onSettings}>
          Settings
        </MenuItem>
        {isAdmin && (
          <MenuItem startIcon="group" onClick={onUsers}>
            Manage users
          </MenuItem>
        )}
      </MenuGroup>
      <MenuGroup>
        <MenuSubmenu>
          <MenuSubmenuTrigger startIcon={colorMode === "dark" ? "dark_mode" : "light_mode"}>
            Theme
          </MenuSubmenuTrigger>
          <MenuPopup>
            {THEMES.map((theme) => (
              // Stays open so the change is visible
              <MenuItem
                key={theme.value}
                startIcon={theme.icon}
                endIcon={colorModeSetting === theme.value ? "check" : undefined}
                closeOnClick={false}
                onClick={() => setColorMode(theme.value)}
              >
                {theme.label}
              </MenuItem>
            ))}
          </MenuPopup>
        </MenuSubmenu>
      </MenuGroup>
      <MenuGroup>
        <MenuItem startIcon="logout" onClick={logOut}>
          Log out
        </MenuItem>
      </MenuGroup>
    </>
  );
}
