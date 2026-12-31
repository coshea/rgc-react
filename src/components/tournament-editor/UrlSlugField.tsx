import React from "react";
import { FieldError, Input, TextField } from "@heroui/react";
import { Label } from "react-aria-components";

interface UrlSlugFieldProps {
  value: string;
  onChange: (value: string) => void;
  checking: boolean;
  /** Null while unknown. */
  available: boolean | null;
  error?: string;
}

export const UrlSlugField: React.FC<UrlSlugFieldProps> = ({
  value,
  onChange,
  checking,
  available,
  error,
}) => (
  <TextField isInvalid={!!error} value={value} onChange={onChange}>
    <Label>URL Slug</Label>
    <div className="flex items-center gap-0 rounded-md border border-border overflow-hidden focus-within:ring-2 focus-within:ring-primary">
      <span className="px-3 py-2 text-sm text-muted bg-surface-2 select-none border-r border-border whitespace-nowrap">
        /tournaments/
      </span>
      <Input
        className="flex-1 min-w-0 border-none focus:outline-none px-3 py-2 text-sm bg-transparent"
        placeholder="2026-tournament-name"
        aria-label="URL slug"
      />
    </div>
    {checking && (
      <p className="text-xs text-muted mt-1">Checking availability…</p>
    )}
    {!checking && available === true && value && (
      <p className="text-xs text-success mt-1">✓ Available</p>
    )}
    {!checking && available === false && (
      <p className="text-xs text-danger mt-1">✗ Already taken</p>
    )}
    <FieldError>{error}</FieldError>
  </TextField>
);
