/** A macOS notification. Title and body go to osascript as arguments, never into the script, so no text can break out of it. */
export function notify(title: string, body: string) {
  try {
    Bun.spawn(
      [
        'osascript',
        '-e',
        'on run argv',
        '-e',
        'display notification (item 2 of argv) with title (item 1 of argv)',
        '-e',
        'end run',
        title,
        body,
      ],
      { stdout: 'ignore', stderr: 'ignore' },
    )
  } catch (err) {
    console.error('Could not show a notification:', err)
  }
}
