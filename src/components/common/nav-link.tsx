import { Link } from "@tanstack/react-router"

import { useSidebar } from "@/components/ui/sidebar"

// Router link for "/..." urls, plain anchor for placeholders such as "#".
export function NavLink({
  url,
  onClick,
  ...props
}: React.ComponentProps<"a"> & { url: string }) {
  const { setOpenMobile } = useSidebar()

  if (!url.startsWith("/")) {
    return <a href={url} onClick={onClick} {...props} />
  }

  return (
    <Link
      to={url}
      onClick={(event) => {
        onClick?.(event)
        setOpenMobile(false)
      }}
      {...props}
    />
  )
}
