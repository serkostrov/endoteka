import { ChevronUp, LogOut, PanelLeftClose, PanelLeftOpen, UserX } from 'lucide-react'
import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { flattenNavItems, isNavItemActive, type NavGroup, type NavItem } from '@/config/navigation'
import { AccountSwitcherItems } from '@/features/auth/components/AccountSwitcher'
import { ProfileAvatarEditor } from '@/features/auth/components/ProfileAvatarEditor'
import { useAuth, useHasPermission } from '@/features/auth'
import { signOut } from '@/features/auth/services/auth-service'
import { NotificationsButton } from '@/features/notifications'
import { TasksNavTree } from '@/features/tasks/components/TasksNavTree'
import { AppBrandLogo } from '@/features/settings/components/AppBrandLogo'
import { Permission } from '@/lib/constants/permissions'
import { routes } from '@/lib/constants/routes'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { getInitials } from '@/lib/utils/initials'

type AppSidebarProps = {
  groups: NavGroup[]
  collapsed: boolean
  onNavigate?: () => void
  onToggleCollapsed?: () => void
}

export function AppSidebar({ groups, collapsed, onNavigate, onToggleCollapsed }: AppSidebarProps) {
  const { user } = useAuth()
  const location = useLocation()
  const items = flattenNavItems(groups)
  const displayName = user?.fullName || user?.email || 'Пользователь'
  const initials = getInitials(displayName)
  const canReadNotifications = useHasPermission(Permission.NotificationsRead)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)

  async function handleSignOut(forget: boolean) {
    setSignOutError(null)
    setIsSigningOut(true)

    try {
      await signOut({ forget })
      window.location.assign(routes.login)
    } catch (error) {
      setSignOutError(getErrorMessage(error))
      setIsSigningOut(false)
    }
  }

  const collapseLabel = collapsed ? 'Развернуть меню' : 'Свернуть меню'
  const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose

  const collapseButton = onToggleCollapsed ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          onClick={onToggleCollapsed}
          aria-label={collapseLabel}
        >
          <CollapseIcon className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">{collapseLabel}</TooltipContent>
    </Tooltip>
  ) : null

  return (
    <div
      className={cn(
        'flex h-full flex-col bg-sidebar text-sidebar-foreground',
        collapsed ? 'w-full items-center' : 'w-max max-w-full',
      )}
    >
      <div
        className={cn(
          'flex w-full border-b border-sidebar-border',
          collapsed ? 'flex-col items-center gap-1 px-1 py-2' : 'h-12 items-center gap-2 px-2',
        )}
      >
        <AppBrandLogo collapsed={collapsed} className={collapsed ? undefined : 'min-w-0 flex-1'} />
        {collapseButton}
      </div>

      <div className="min-h-0 w-full flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain">
        <nav
          aria-label="Основная навигация"
          className={cn(
            'w-full space-y-4 py-3',
            collapsed ? 'flex flex-col items-center px-1' : null,
          )}
        >
          {groups.map((group) => (
            <div key={group.id} className={cn('w-full', collapsed && 'flex flex-col items-center')}>
              {collapsed ? (
                <span className="sr-only">{group.label}</span>
              ) : (
                <p className="mb-1 px-5 text-[11px] font-medium tracking-wide whitespace-nowrap text-sidebar-foreground/45 uppercase">
                  {group.label}
                </p>
              )}
              <ul className={cn('w-full space-y-0.5', collapsed && 'flex flex-col items-center')}>
                {group.items.map((item) => (
                  <li key={item.to} className={collapsed ? 'flex w-full justify-center' : 'w-full'}>
                    <SidebarLink
                      item={item}
                      collapsed={collapsed}
                      isActive={isNavItemActive(location.pathname, item, items)}
                      onNavigate={onNavigate}
                    />
                    {/* Подменю задач раскрывается, когда открыт раздел «Задачи». */}
                    {!collapsed && item.to === routes.tasks && location.pathname.startsWith(routes.tasks) ? (
                      <TasksNavTree onNavigate={onNavigate} />
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div
        className={cn(
          'w-full border-t border-sidebar-border',
          collapsed ? 'flex flex-col items-center gap-1 p-1' : 'flex items-center gap-1 p-2',
        )}
      >
        <DropdownMenu open={accountMenuOpen} onOpenChange={setAccountMenuOpen}>
          <DropdownMenuTrigger asChild>
            {collapsed ? (
              <button
                type="button"
                className="flex size-8 items-center justify-center rounded-md hover:bg-sidebar-accent"
                aria-label={displayName}
              >
                <Avatar size="sm">
                  {user?.avatarUrl ? <AvatarImage src={user.avatarUrl} alt="" /> : null}
                  <AvatarFallback>{initials}</AvatarFallback>
                </Avatar>
              </button>
            ) : (
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-sidebar-accent"
              >
                <Avatar size="sm">
                  {user?.avatarUrl ? <AvatarImage src={user.avatarUrl} alt="" /> : null}
                  <AvatarFallback>{initials}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{displayName}</span>
                  {user?.email ? (
                    <span className="block truncate text-[11px] text-sidebar-foreground/55">{user.email}</span>
                  ) : null}
                </span>
                <ChevronUp className="size-3.5 shrink-0 text-sidebar-foreground/55" />
              </button>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent side={collapsed ? 'right' : 'top'} align={collapsed ? 'end' : 'start'} className="w-80 p-1.5">
            <div className="flex items-center gap-3 p-2">
              <ProfileAvatarEditor />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{user?.fullName || 'Пользователь'}</p>
                <p className="text-muted-foreground truncate text-xs">{user?.email}</p>
                <p className="text-primary mt-0.5 text-[11px]">Сейчас в системе</p>
                <p className="text-muted-foreground mt-0.5 text-[11px]">Нажмите на фото, чтобы заменить</p>
              </div>
            </div>
            <DropdownMenuSeparator className="my-1.5" />
            <AccountSwitcherItems onDone={() => setAccountMenuOpen(false)} />
            <DropdownMenuSeparator className="my-1.5" />
            {signOutError ? <p className="text-destructive px-2 py-1.5 text-xs">{signOutError}</p> : null}
            <DropdownMenuItem
              disabled={isSigningOut}
              className="rounded-md"
              onSelect={(event) => {
                event.preventDefault()
                void handleSignOut(false)
              }}
            >
              <LogOut className="size-4" />
              {isSigningOut ? 'Выход…' : 'Выйти'}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={isSigningOut}
              className="rounded-md"
              title="На этом компьютере снова понадобится пароль"
              onSelect={(event) => {
                event.preventDefault()
                void handleSignOut(true)
              }}
            >
              <UserX className="size-4" />
              Выйти и забыть
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {canReadNotifications ? (
          <NotificationsButton
            side={collapsed ? 'right' : 'top'}
            align="end"
            className="shrink-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          />
        ) : null}
      </div>
    </div>
  )
}

function SidebarLink({
  item,
  collapsed,
  isActive,
  onNavigate,
}: {
  item: NavItem
  collapsed: boolean
  isActive: boolean
  onNavigate?: () => void
}) {
  const Icon = item.icon
  const count = item.badgeCount ?? 0
  const link = (
    <NavLink
      to={item.to}
      onClick={onNavigate}
      aria-current={isActive ? 'page' : undefined}
      className={cn(
        'group/nav flex items-center text-sm transition-colors',
        collapsed
          ? 'relative size-8 justify-center rounded-md'
          : 'mx-2.5 w-[calc(100%-1.25rem)] gap-2.5 rounded-[10px] px-2.5 py-1.5 whitespace-nowrap',
        isActive
          ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
          : 'text-sidebar-foreground hover:bg-sidebar-accent/70',
      )}
    >
      <Icon
        className={cn(
          'shrink-0',
          collapsed ? 'size-4' : 'size-[17px]',
          isActive ? 'text-white' : 'text-[#ADB5BD] group-hover/nav:text-sidebar-foreground',
        )}
        aria-hidden="true"
      />
      {collapsed ? <span className="sr-only">{item.label}</span> : <span className="whitespace-nowrap">{item.label}</span>}
      {count > 0 && collapsed ? (
        <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-medium text-primary-foreground">
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
      {count > 0 && !collapsed ? (
        <span
          className="ml-auto flex h-5 min-w-[22px] items-center justify-center rounded-md bg-white/12 px-1.5 text-[11.5px] font-semibold text-[#F8F9FA] tabular-nums"
          title={`${count} ${openTasksWord(count)}`}
        >
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
    </NavLink>
  )

  if (!collapsed) {
    return link
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">
        {count > 0 ? `${item.label} (${count > 99 ? '99+' : count})` : item.label}
      </TooltipContent>
    </Tooltip>
  )
}

function openTasksWord(n: number) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'открытая задача'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'открытые задачи'
  return 'открытых задач'
}
