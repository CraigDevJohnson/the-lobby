export function Checking({ children }: { children: string }) {
  return (
    <p className="lobby-status mc-checking" role="status">
      <span className="lobby-status-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {children}
    </p>
  );
}

export function Problem({
  title,
  detail,
  titleRef,
  calm,
  className,
  children,
}: {
  title: string;
  detail?: string;
  titleRef?: React.RefObject<HTMLParagraphElement | null>;
  calm?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className ? `lobby-problem ${className}` : "lobby-problem"}>
      <div className="mc-problem-says" role={calm ? undefined : "alert"}>
        <p ref={titleRef} className="lobby-problem-title" tabIndex={-1}>
          {title}
        </p>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </div>
  );
}
