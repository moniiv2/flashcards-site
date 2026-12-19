import React from 'react';
import { config } from '@fortawesome/fontawesome-svg-core';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faArrowLeft,
  faArrowRight,
  faBars,
  faBolt,
  faBookOpen,
  faClipboardCheck,
  faDownload,
  faHouse,
  faLayerGroup,
  faPen,
  faPlus,
  faRightFromBracket,
  faRotateRight,
  faShuffle,
  faSliders,
  faTrash,
  faUpload,
  faWandMagicSparkles,
  faXmark
} from '@fortawesome/free-solid-svg-icons';
import {
  faCircleCheck,
  faCircleXmark,
  faEye,
  faFaceFrown,
  faFaceSmile,
  faFilePdf,
  faLightbulb
} from '@fortawesome/free-regular-svg-icons';
import { faGoogle } from '@fortawesome/free-brands-svg-icons';

config.autoAddCss = false;

export type IconName =
  | 'plus'
  | 'trash'
  | 'arrow-left'
  | 'arrow-right'
  | 'bolt'
  | 'rotate'
  | 'circle-check'
  | 'eye'
  | 'face-frown'
  | 'face-smile'
  | 'house'
  | 'layer-group'
  | 'lightbulb'
  | 'pen'
  | 'file-pdf'
  | 'upload'
  | 'shuffle'
  | 'sparkles'
  | 'clipboard-check'
  | 'sliders'
  | 'logout'
  | 'download'
  | 'google'
  | 'circle-xmark'
  | 'book-open'
  | 'menu'
  | 'close';

const ICON_DEFS: Record<IconName, IconDefinition> = {
  plus: faPlus,
  trash: faTrash,
  'arrow-left': faArrowLeft,
  'arrow-right': faArrowRight,
  bolt: faBolt,
  rotate: faRotateRight,
  'circle-check': faCircleCheck,
  'circle-xmark': faCircleXmark,
  eye: faEye,
  'face-frown': faFaceFrown,
  'face-smile': faFaceSmile,
  house: faHouse,
  'layer-group': faLayerGroup,
  lightbulb: faLightbulb,
  pen: faPen,
  'file-pdf': faFilePdf,
  upload: faUpload,
  shuffle: faShuffle,
  sparkles: faWandMagicSparkles,
  'clipboard-check': faClipboardCheck,
  sliders: faSliders,
  logout: faRightFromBracket,
  download: faDownload,
  google: faGoogle,
  'book-open': faBookOpen,
  menu: faBars,
  close: faXmark
};

export interface IconProps {
  name: IconName;
  className?: string;
}

export const Icon: React.FC<IconProps> = ({ name, className = '' }) => {
  return (
    <span className={`icon ${className}`.trim()} aria-hidden="true">
      <FontAwesomeIcon icon={ICON_DEFS[name]} />
    </span>
  );
};
