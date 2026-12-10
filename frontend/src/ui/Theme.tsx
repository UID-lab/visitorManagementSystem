import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { ConfigProvider, theme } from 'antd';
import { MoonOutlined, SunOutlined } from '@ant-design/icons';

const ThemeContext = createContext({ dark: false, toggle: () => {} });
export const useTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('vms-theme');
    return saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  function toggle() {
    localStorage.setItem('vms-theme', dark ? 'light' : 'dark');
    setDark(!dark);
  }
  return <ThemeContext.Provider value={{ dark, toggle }}>
    <ConfigProvider theme={{ algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm }}>
      {children}
    </ConfigProvider>
  </ThemeContext.Provider>;
}

export function ThemeToggle() {
  const { dark, toggle } = useTheme();
  return <button type="button" className="button button--secondary theme-toggle"
    aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggle}>
    {dark ? <SunOutlined aria-hidden="true" /> : <MoonOutlined aria-hidden="true" />}
  </button>;
}
