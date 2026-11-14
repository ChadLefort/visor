import type { FrameIconName } from '@visor/shared/frame-icons';

// Home Assistant's Material Design icons for rooms, by name without `mdi:`, to the nearest shared
// frame icon. Variants like `-outline` or `-variant` fall back to their base name.
const MDI: Record<string, FrameIconName> = {
  home: 'house',
  house: 'house',
  'home-floor-0': 'house',
  'home-floor-1': 'house',
  'home-floor-2': 'house',
  sofa: 'sofa',
  'sofa-single': 'sofa',
  couch: 'sofa',
  television: 'tv',
  'television-classic': 'tv',
  bed: 'bed-double',
  'bed-king': 'bed-double',
  'bed-queen': 'bed-double',
  'bed-double': 'bed-double',
  'bed-single': 'bed-double',
  'bed-empty': 'bed-double',
  'silverware-fork-knife': 'utensils',
  silverware: 'utensils',
  'silverware-variant': 'utensils',
  'chef-hat': 'utensils',
  stove: 'utensils',
  'pot-steam': 'utensils',
  'table-chair': 'utensils',
  'table-furniture': 'utensils',
  fridge: 'refrigerator',
  shower: 'bath',
  'shower-head': 'bath',
  bathtub: 'bath',
  toilet: 'bath',
  'paper-roll': 'bath',
  'washing-machine': 'washing-machine',
  'tumble-dryer': 'washing-machine',
  garage: 'car',
  'garage-open': 'car',
  car: 'car',
  'car-side': 'car',
  desk: 'monitor',
  'desk-lamp': 'lamp-desk',
  monitor: 'monitor',
  laptop: 'monitor',
  'desktop-classic': 'monitor',
  briefcase: 'briefcase',
  'office-building': 'briefcase',
  baby: 'baby',
  'baby-carriage': 'baby',
  'baby-face': 'baby',
  'human-baby-changing-table': 'baby',
  'teddy-bear': 'baby',
  tree: 'trees',
  'pine-tree': 'trees',
  forest: 'trees',
  grass: 'trees',
  flower: 'flower-2',
  'flower-tulip': 'flower-2',
  sprout: 'flower-2',
  'gamepad-variant': 'gamepad-2',
  'controller-classic': 'gamepad-2',
  door: 'door-closed',
  'door-open': 'door-open',
  'door-closed': 'door-closed',
  stairs: 'house',
  'shield-home': 'shield',
  lamp: 'lamp',
  'floor-lamp': 'lamp',
  dog: 'dog',
  'dog-side': 'dog',
  cat: 'cat',
  'robot-vacuum': 'bot',
  robot: 'bot',
  music: 'eighth-notes',
  'music-note': 'eighth-notes',
  speaker: 'speaker',
  'weather-sunny': 'sun',
  sun: 'sun',
  'umbrella-beach': 'umbrella',
  warehouse: 'warehouse',
  'home-city': 'house',
};

/** Home Assistant's area icon, like `mdi:sofa`, as the nearest shared frame icon; none if none fits. */
export const mdiIcon = (icon: unknown): FrameIconName | undefined => {
  if (typeof icon !== 'string' || !icon.startsWith('mdi:')) return undefined;

  const name = icon.slice(4);

  return MDI[name] ?? MDI[name.replace(/-(outline|variant|box|circle)+$/, '')];
};

/** An area chip's icon: the owner's pick, else Home Assistant's mapped, else none. */
export const areaIcon = (
  picked: FrameIconName | undefined,
  homeAssistant: unknown,
): FrameIconName | undefined => picked ?? mdiIcon(homeAssistant);
