'use client';

import type { ReactNode } from 'react';
import ArtIcon, { type ArtIconName } from './ArtIcon';
import { cn } from './art.utils';

/** External "how to" page shown after the helper text; opens in a new tab. */
type ArtHelpLink = { href: string; label: string };

interface ArtHelperTextProps {
  errorText?: string;
  helperText?: string;
  helpLink?: ArtHelpLink;
}

const ICON_SIZE = 13;

function ArtFieldNote({ icon, className, children }: { icon: ArtIconName; className: string; children: ReactNode }) {
  return (
    <p className={cn('art-field-note', className)}>
      <ArtIcon name={icon} size={ICON_SIZE} className="art-field-note-icon" />
      <span>{children}</span>
    </p>
  );
}

function ArtHelperText({ errorText, helperText, helpLink }: ArtHelperTextProps) {
  if (!errorText && !helperText && !helpLink) return null;
  return (
    <>
      {errorText && <ArtFieldNote icon="AlertCircle" className="art-field-error">{errorText}</ArtFieldNote>}
      {(helperText || helpLink) && (
        <ArtFieldNote icon="Info" className="art-field-helper">
          {helperText}
          {helperText && helpLink && ' '}
          {helpLink && (
            <a href={helpLink.href} target="_blank" rel="noopener noreferrer" className="art-field-help-link">
              {helpLink.label} ↗
            </a>
          )}
        </ArtFieldNote>
      )}
    </>
  );
}

ArtHelperText.displayName = 'ArtHelperText';

export default ArtHelperText;
export { ArtHelperText };
export type { ArtHelperTextProps, ArtHelpLink };
