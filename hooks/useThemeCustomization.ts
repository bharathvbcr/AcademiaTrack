import { useLocalStorage } from './useLocalStorage';

interface CustomTheme {
  id: string;
  name: string;
}

const defaultThemes: CustomTheme[] = [
  { id: 'default', name: 'Minimal Dark' },
  { id: 'dark-default', name: 'Minimal Dark (High Contrast)' },
];

export const useThemeCustomization = () => {
  const [customThemes] = useLocalStorage<CustomTheme[]>('custom-themes', defaultThemes);
  const [activeThemeId, setActiveThemeId] = useLocalStorage<string>('active-theme-id', 'default');
  const [fontSize, setFontSize] = useLocalStorage<'small' | 'medium' | 'large'>('font-size', 'medium');
  const [fontFamily, setFontFamily] = useLocalStorage<string>('font-family', 'system');
  const [density, setDensity] = useLocalStorage<'compact' | 'comfortable' | 'spacious'>('view-density', 'comfortable');

  return {
    customThemes,
    activeThemeId,
    fontSize,
    fontFamily,
    density,
    setActiveThemeId,
    setFontSize,
    setFontFamily,
    setDensity,
  };
};
