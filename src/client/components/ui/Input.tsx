import {
  forwardRef,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
  type ReactNode,
  useId,
  useRef,
  useImperativeHandle,
} from 'react';
import { cn } from '~/client/lib/format';

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  placeholder?: string;
  helperText?: string;
  error?: string;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  variant?: 'filled' | 'outlined';
  fullWidth?: boolean;
};

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      label,
      placeholder,
      helperText,
      error,
      leadingIcon,
      trailingIcon,
      variant = 'outlined',
      fullWidth = true,
      disabled,
      required,
      id: providedId,
      onBlur,
      onChange,
      ...props
    },
    ref,
  ) => {
    const generatedId = useId();
    const id = providedId ?? generatedId;
    const errorId = `${id}-error`;
    const helperId = `${id}-helper`;
    const inputRef = useRef<HTMLInputElement>(null);

    useImperativeHandle(ref, () => inputRef.current!, []);

    const describedBy =
      [error && errorId, helperText && helperId].filter(Boolean).join(' ') || undefined;

    return (
      <div className={cn('relative', fullWidth && 'w-full')}>
        {label && (
          <label htmlFor={id} className="mb-1.5 block text-label-large font-medium text-on-surface">
            {label}
            {required && (
              <span className="text-error ml-0.5" aria-hidden="true">
                *
              </span>
            )}
          </label>
        )}
        <div className="relative">
          {leadingIcon && (
            <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-label-tertiary">
              {leadingIcon}
            </div>
          )}
          <input
            ref={inputRef}
            id={id}
            placeholder={placeholder}
            disabled={disabled}
            required={required}
            aria-invalid={error ? 'true' : 'false'}
            aria-describedby={describedBy}
            aria-required={required}
            onBlur={onBlur}
            onChange={onChange}
            className={cn(
              'w-full h-10 rounded-input bg-surface-container-highest',
              'border border-outline',
              'px-3 text-body-medium text-on-surface placeholder:text-label-tertiary',
              'outline-none transition-all duration-fast',
              'disabled:cursor-not-allowed disabled:opacity-50',
              variant === 'outlined' && [
                'focus:border-primary focus:ring-2 focus:ring-primary/20',
                'hover:border-label-tertiary',
              ],
              variant === 'filled' && [
                'rounded-input-top bg-surface-container-high',
                'border-b-2 border-outline',
                'focus:border-primary focus:border-b-2',
              ],
              leadingIcon && 'pl-10',
              trailingIcon && 'pr-10',
              error && 'border-error focus:border-error focus:ring-error/20',
              className,
            )}
            {...props}
          />
          {trailingIcon && (
            <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-label-tertiary">
              {trailingIcon}
            </div>
          )}
        </div>
        {error && (
          <p id={errorId} role="alert" className="mt-1.5 text-label-small text-error">
            {error}
          </p>
        )}
        {helperText && !error && (
          <p id={helperId} className="mt-1.5 text-label-small text-label-tertiary">
            {helperText}
          </p>
        )}
      </div>
    );
  },
);
Input.displayName = 'Input';

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label?: string;
  placeholder?: string;
  helperText?: string;
  error?: string;
  variant?: 'filled' | 'outlined';
  fullWidth?: boolean;
};

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      className,
      label,
      placeholder,
      helperText,
      error,
      variant = 'outlined',
      fullWidth = true,
      disabled,
      required,
      id: providedId,
      rows = 3,
      onBlur,
      onChange,
      ...props
    },
    ref,
  ) => {
    const generatedId = useId();
    const id = providedId ?? generatedId;
    const errorId = `${id}-error`;
    const helperId = `${id}-helper`;
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    useImperativeHandle(ref, () => textareaRef.current!, []);

    const describedBy =
      [error && errorId, helperText && helperId].filter(Boolean).join(' ') || undefined;

    return (
      <div className={cn('relative', fullWidth && 'w-full')}>
        {label && (
          <label htmlFor={id} className="mb-1.5 block text-label-large font-medium text-on-surface">
            {label}
            {required && (
              <span className="text-error ml-0.5" aria-hidden="true">
                *
              </span>
            )}
          </label>
        )}
        <div className="relative">
          <textarea
            ref={textareaRef}
            id={id}
            placeholder={placeholder}
            disabled={disabled}
            required={required}
            rows={rows}
            aria-invalid={error ? 'true' : 'false'}
            aria-describedby={describedBy}
            aria-required={required}
            onBlur={onBlur}
            onChange={onChange}
            className={cn(
              'w-full resize-y text-body-medium text-on-surface placeholder:text-label-tertiary',
              'outline-none transition-all duration-fast',
              'disabled:cursor-not-allowed disabled:opacity-50',
              variant === 'outlined' && [
                'rounded-input bg-surface-container-highest',
                'border border-outline',
                'p-3',
                'focus:border-primary focus:ring-2 focus:ring-primary/20',
                'hover:border-label-tertiary',
              ],
              variant === 'filled' && [
                'rounded-input-top bg-surface-container-high',
                'border-b-2 border-outline',
                'p-3',
                'focus:border-primary focus:border-b-2',
              ],
              error && 'border-error focus:border-error focus:ring-error/20',
              className,
            )}
            {...props}
          />
        </div>
        {error && (
          <p id={errorId} role="alert" className="mt-1.5 text-label-small text-error">
            {error}
          </p>
        )}
        {helperText && !error && (
          <p id={helperId} className="mt-1.5 text-label-small text-label-tertiary">
            {helperText}
          </p>
        )}
      </div>
    );
  },
);
Textarea.displayName = 'Textarea';
