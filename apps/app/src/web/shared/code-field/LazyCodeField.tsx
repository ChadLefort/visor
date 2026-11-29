import { preloadable } from '@visor/ui/preloadable';
import { Suspense } from 'react';

import { CodeFieldLabel } from './code-field-parts';
import type { CodeFieldProps } from './code-field-parts';
import './assets/code-field.css';

const Field = preloadable(() => import('./CodeField').then((module) => module.CodeField));

// The field's own shape while its code loads, a number for each line beside the text, so nothing
// around it moves when it arrives.
const FieldStandIn = ({ label, language, value, placeholder, isInvalid }: CodeFieldProps) => {
  const numbers = Array.from({ length: value.split('\n').length }, (_, at) => at + 1);

  return (
    <div className="code-field" inert>
      <CodeFieldLabel label={label} language={language.label} />
      <div className="code-field-box" data-invalid={isInvalid || undefined}>
        <div className="code-field-stand-in">
          <div className="code-field-stand-in-numbers">
            {numbers.map((number) => (
              <span key={number}>{number}</span>
            ))}
          </div>
          <div className="code-field-stand-in-text">
            {value || <span className="cm-placeholder">{placeholder}</span>}
          </div>
        </div>
      </div>
    </div>
  );
};

export const LazyCodeField = (props: CodeFieldProps) => (
  <Suspense fallback={<FieldStandIn {...props} />}>
    <Field {...props} />
  </Suspense>
);
