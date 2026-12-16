import { requireUserId } from '@/lib/session';
import { getAppData } from '@/server/services/app-data';
import { listTodos } from '@/server/services/todos';
import { TodoScreen } from '@/ui/screens/TodoScreen';

export const metadata = { title: 'To-do · Total Recall' };

export default async function TodoPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [userId, { view }] = await Promise.all([requireUserId(), searchParams]);
  const [data, todos] = await Promise.all([getAppData(userId), listTodos(userId, { done: true })]);
  return (
    <TodoScreen
      data={data}
      items={[...todos.open, ...todos.done]}
      doneTotal={todos.doneTotal}
      initialView={view === 'calendar' ? 'calendar' : 'list'}
    />
  );
}
