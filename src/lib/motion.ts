export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

export const SPRING_SNAPPY = {
  type: "spring" as const,
  stiffness: 480,
  damping: 34,
  mass: 0.8,
};

export const SPRING_SOFT = {
  type: "spring" as const,
  stiffness: 340,
  damping: 30,
};

export const TAP_BUTTON = { scale: 0.96 };
export const TAP_CARD = { scale: 0.985 };
export const TAP_ICON = { scale: 0.9 };
export const HOVER_CARD = { y: -3 };
