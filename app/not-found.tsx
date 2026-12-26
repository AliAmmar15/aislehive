import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="sign-in">
      <h1>Page not available</h1>
      <p>It doesn’t exist, or your role can’t open it.</p>
      <Link href="/">Back to Dashboard</Link>
    </main>
  )
}
