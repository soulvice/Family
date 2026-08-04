import { CheckIcon, MonitorIcon, MoonIcon, SunIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@/components/ui/menu'
import { useTheme } from '@/contexts/theme-context'

const options = [
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'system', label: 'System', icon: MonitorIcon },
] as const

export function ThemeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme()

  const Icon = resolvedTheme === 'dark' ? MoonIcon : SunIcon

  return (
    <Menu>
      <MenuTrigger render={<Button variant="ghost" size="icon" aria-label="Toggle theme" />}>
        <Icon />
      </MenuTrigger>
      <MenuPopup align="end">
        {options.map(({ value, label, icon: OptionIcon }) => (
          <MenuItem key={value} onClick={() => setTheme(value)}>
            <OptionIcon />
            {label}
            {theme === value && <CheckIcon className="ml-auto opacity-80" />}
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  )
}
