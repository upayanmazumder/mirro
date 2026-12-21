export function FormError({ message }: { message: string | null }) {
  return (
    <p role="alert" className="text-danger min-h-6">
      {message}
    </p>
  );
}
