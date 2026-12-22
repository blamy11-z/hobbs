// Who Hobbs' commits are by. Never a person: the history they land in is public.
export const AUTHOR = { name: 'hobbs-crew', email: 'hobbs-crew@users.noreply.github.com' };

export function authorEnv(date: string): Record<string, string> {
  return {
    GIT_AUTHOR_NAME: AUTHOR.name, GIT_AUTHOR_EMAIL: AUTHOR.email, GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: AUTHOR.name, GIT_COMMITTER_EMAIL: AUTHOR.email, GIT_COMMITTER_DATE: date,
  };
}
