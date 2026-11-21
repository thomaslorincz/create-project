## Styling (frontend)

- Build UI from the shadcn/ui components in `frontend/src/components/ui`. Add missing ones with `bunx shadcn add <component>` from `frontend/` rather than writing them by hand
- Colors come from the theme tokens in `frontend/src/index.css` (`bg-background`, `text-muted-foreground`, `border-border`, ...). Don't hardcode hex, rgb or Tailwind palette colors in components. If a color is missing, add a token there first
