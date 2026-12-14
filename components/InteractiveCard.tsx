import React from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';

export interface InteractiveCardProps extends Omit<React.HTMLAttributes<HTMLElement>, 'onClick' | 'onKeyDown' | 'role' | 'tabIndex'> {
  /**
   * Optional Framer Motion props. When provided, renders a `<motion.article>`
   * instead of a plain `<article>`.
   */
  motionProps?: Pick<
    HTMLMotionProps<'article'>,
    'variants' | 'initial' | 'animate' | 'exit' | 'whileHover' | 'transition' | 'layout'
  >;
}

/**
 * Shared semantic `<article>` card shell for interactive cards.
 *
 * Pair with `<InteractiveCardPrimaryButton>` inside the card heading to provide
 * a full-card pointer hit target via CSS `::after` without nesting interactive
 * controls. Any sibling interactive controls (action toolbars, drag handles)
 * MUST set `relative z-10` (or `absolute ... z-10`) so they sit above the
 * stretched primary button overlay.
 */
export const InteractiveCard = React.forwardRef<HTMLElement, InteractiveCardProps>(
  ({ className = '', motionProps, children, style, onContextMenu, ...rest }, ref) => {
    const mergedClassName = `group relative ${className}`.trim();

    if (motionProps) {
      return (
        <motion.article
          ref={ref}
          {...motionProps}
          className={mergedClassName}
          style={style as HTMLMotionProps<'article'>['style']}
          onContextMenu={onContextMenu}
        >
          {children}
        </motion.article>
      );
    }

    return (
      <article
        ref={ref}
        className={mergedClassName}
        style={style}
        onContextMenu={onContextMenu}
        {...rest}
      >
        {children}
      </article>
    );
  }
);

InteractiveCard.displayName = 'InteractiveCard';

export interface InteractiveCardPrimaryButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  children: React.ReactNode;
}

/**
 * Primary native `<button type="button">` rendered inside a card heading.
 *
 * Uses `after:content-[''] after:absolute after:inset-0` to stretch its click
 * target across the enclosing `<InteractiveCard>` (`position: relative` or
 * `position: absolute`) without making the outer card itself interactive.
 * Do NOT add `position: relative` to this button or its heading wrapper.
 */
export const InteractiveCardPrimaryButton = React.forwardRef<
  HTMLButtonElement,
  InteractiveCardPrimaryButtonProps
>(({ className = '', children, ...rest }, ref) => (
  <button
    ref={ref}
    type="button"
    className={`cursor-pointer text-left after:content-[''] after:absolute after:inset-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#dc2626] ${className}`.trim()}
    {...rest}
  >
    {children}
  </button>
));

InteractiveCardPrimaryButton.displayName = 'InteractiveCardPrimaryButton';

export default InteractiveCard;
