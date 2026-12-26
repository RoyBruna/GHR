export const DESIGN_TOKENS = {
  colors: {
    bg: {
      canvas: '#F8F9FA',
      surface: '#FFFFFF',
      subtle: '#F1F3F5',
      hover: '#E9ECEF',
    },
    border: {
      default: '#DEE2E6',
      strong: '#ADB5BD',
      focus: '#1D4ED8',
    },
    text: {
      primary: '#111827',
      secondary: '#4B5563',
      muted: '#6B7280',
      inverse: '#FFFFFF',
    },
    accent: {
      primary: '#1E3A5F',
      hover: '#162C47',
      subtle: '#EBF1F6',
      border: '#B8CDE0',
    },
    status: {
      success: { text: '#15803D', bg: '#F0FDF4', border: '#BBF7D0' },
      warning: { text: '#B45309', bg: '#FFFBEB', border: '#FDE68A' },
      danger: { text: '#B91C1C', bg: '#FEF2F2', border: '#FECACA' },
      info: { text: '#1D4ED8', bg: '#EFF6FF', border: '#BFDBFE' },
      neutral: { text: '#374151', bg: '#F3F4F6', border: '#D1D5DB' },
    },
  },
  radii: {
    none: '0px',
    xs: '2px',
    sm: '4px',
  },
  shadows: {
    none: 'none',
    popover: '0 1px 3px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.06)',
  },
  typography: {
    sans: 'Inter, ui-sans-serif, system-ui, -apple-system, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  layout: {
    sidebarWidthPx: 224,
    topbarHeightPx: 48,
    tableRowHeightPx: 38,
  },
} as const;
