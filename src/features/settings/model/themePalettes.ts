/** 設定の色見本と画面に共通で使う配色アセット。 */
export const themePalettes = {
  sakura: { label: '桜', colors: ['#fff1ed', '#f8dee4', '#fff3f5', '#482432', '#6d4d59', '#997f88', '#a43459', '#f1d6de', '#ffffff', '#dacace', '#ae2440'] },
  leaf: { label: '若葉', colors: ['#e7f2e2', '#cae1d4', '#ebf7ef', '#142f27', '#3f574f', '#73877f', '#116448', '#cae1d6', '#ffffff', '#c0cfc7', '#ae2440'] },
  ocean: { label: '海', colors: ['#063047', '#034556', '#062e42', '#e5fcff', '#b8d3d9', '#83a1ac', '#62ebdd', '#144a59', '#063047', '#335768', '#ffa8ae'] },
  lavender: { label: 'ラベンダー', colors: ['#ede6ff', '#e2d7f4', '#f6f1ff', '#36234e', '#5c4c71', '#8a7e9c', '#643aa1', '#e0d6f1', '#ffffff', '#d0c8dc', '#ae2440'] },
  glass: { label: 'ガラス', colors: ['#def6fe', '#cdeaf4', '#e8faff', '#0c3646', '#385d6b', '#6d8c97', '#006579', '#c5e4eb', '#ffffff', '#bcd3da', '#ae2440'] },
  gold: { label: 'ゴールド', colors: ['#201b19', '#392c1f', '#231d19', '#fff3d9', '#d3c8b3', '#9e9585', '#f2cb7c', '#423728', '#201b19', '#4f483f', '#ffa8ae'] },
  silver: { label: 'シルバー', colors: ['#e3e6eb', '#cdd0d8', '#f2f4f8', '#1b2330', '#464d58', '#7a7f88', '#394b65', '#d6dbe2', '#ffffff', '#c7cad0', '#ae2440'] },
} as const;

export const paletteTokens = ['surface-base', 'surface-sunken', 'surface-raised', 'ink-primary', 'ink-secondary', 'ink-disabled', 'accent', 'accent-weak', 'on-accent', 'border-hairline', 'danger'] as const;
export type PaletteName = keyof typeof themePalettes;
