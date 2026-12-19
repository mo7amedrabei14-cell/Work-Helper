interface Props {
  size?: number;
  className?: string;
}

export default function WorkHelperMark({ size = 42, className = '' }: Props) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      role="img"
      aria-label="Work Helper"
    >
      <rect x="1" y="1" width="46" height="46" rx="15" fill="#126452" />
      <path d="M12 14h24M12 21h17M12 28h12" stroke="white" strokeWidth="3.2" strokeLinecap="round" />
      <path d="m27 31 4 4 7-9" stroke="#A8F0D4" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7 7h11" stroke="white" strokeOpacity=".22" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
