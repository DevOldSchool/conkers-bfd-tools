import type { InputHTMLAttributes } from "react";

type SearchInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

// Asset names and IDs are not prose, so macOS must not correct them.
export function SearchInput(props: SearchInputProps) {
  return (
    <input
      type="search"
      autoCapitalize="off"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      {...props}
    />
  );
}
