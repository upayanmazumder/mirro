export function FormError({ message }: { message: string | null }) {
  return (
    <p role="alert" className="min-h-6 text-danger">
      {message}
    </p>
  );
}
