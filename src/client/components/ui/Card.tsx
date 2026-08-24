import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '~/client/lib/format';

type CardProps = HTMLAttributes<HTMLDivElement> & {
  variant?: 'elevated' | 'outlined' | 'glass';
  elevation?: 0 | 1 | 2 | 3;
  padding?: 'none' | 'sm' | 'md' | 'lg';
};

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant = 'elevated', elevation = 1, padding = 'md', children, ...props }, ref) => {
    const paddingClasses = {
      none: '',
      sm: 'p-3',
      md: 'p-4',
      lg: 'p-6',
    };

    const elevationClasses = {
      elevated: {
        0: 'elev-0',
        1: 'elev-1',
        2: 'elev-2',
        3: 'elev-3',
      },
      outlined: 'border border-outline',
      glass: 'glass',
    };

    return (
      <div
        ref={ref}
        className={cn(
          'rounded-card',
          paddingClasses[padding],
          variant === 'elevated' ? elevationClasses.elevated[elevation] : elevationClasses[variant],
          className,
        )}
        {...props}
      >
        {children}
      </div>
    );
  },
);
Card.displayName = 'Card';

export const CardHeader = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('mb-3', className)} {...props}>
      {children}
    </div>
  ),
);
CardHeader.displayName = 'CardHeader';

export const CardTitle = forwardRef<HTMLHeadingElement, HTMLAttributes<HTMLHeadingElement>>(
  ({ className, children, ...props }, ref) => (
    <h3
      ref={ref}
      className={cn('font-display text-title-large font-medium text-on-surface', className)}
      {...props}
    >
      {children}
    </h3>
  ),
);
CardTitle.displayName = 'CardTitle';

export const CardDescription = forwardRef<
  HTMLParagraphElement,
  HTMLAttributes<HTMLParagraphElement>
>(({ className, children, ...props }, ref) => (
  <p ref={ref} className={cn('mt-1 text-body-medium text-label-tertiary', className)} {...props}>
    {children}
  </p>
));
CardDescription.displayName = 'CardDescription';

export const CardContent = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('', className)} {...props}>
      {children}
    </div>
  ),
);
CardContent.displayName = 'CardContent';

type CardActionsProps = HTMLAttributes<HTMLDivElement> & {
  align?: 'start' | 'center' | 'end' | 'stretch';
};

export const CardActions = forwardRef<HTMLDivElement, CardActionsProps>(
  ({ className, children, align = 'end', ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'mt-4 flex items-center gap-2',
        align === 'end' && 'justify-end',
        align === 'start' && 'justify-start',
        align === 'center' && 'justify-center',
        align === 'stretch' && 'justify-stretch',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  ),
);
CardActions.displayName = 'CardActions';

export const CardDivider = forwardRef<HTMLHRElement, React.HTMLAttributes<HTMLHRElement>>(
  ({ className, ...props }, ref) => (
    <hr ref={ref} className={cn('border-outline', className)} {...props} />
  ),
);
CardDivider.displayName = 'CardDivider';
