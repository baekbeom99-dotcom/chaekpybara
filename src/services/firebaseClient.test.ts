import { describe, expect, it } from 'vitest';
import { parseFirebaseConfigInput } from './firebaseClient';

describe('parseFirebaseConfigInput', () => {
  it('parses standard JSON firebaseConfig', () => {
    const cfg = parseFirebaseConfigInput(
      JSON.stringify({
        apiKey: 'AIzaTest123',
        authDomain: 'my-book.firebaseapp.com',
        projectId: 'my-book',
        appId: '1:123:web:abc',
      })
    );
    expect(cfg?.projectId).toBe('my-book');
    expect(cfg?.apiKey).toBe('AIzaTest123');
    expect(cfg?.appId).toBe('1:123:web:abc');
  });

  it('parses copied JS snippet from Firebase Console', () => {
    const snippet = `
      const firebaseConfig = {
        apiKey: "AIzaSnippetKey",
        authDomain: "festival.firebaseapp.com",
        projectId: "festival",
        storageBucket: "festival.firebasestorage.app",
        messagingSenderId: "998877",
        appId: "1:998877:web:xyz"
      };
    `;
    const cfg = parseFirebaseConfigInput(snippet);
    expect(cfg).toEqual({
      apiKey: 'AIzaSnippetKey',
      authDomain: 'festival.firebaseapp.com',
      projectId: 'festival',
      storageBucket: 'festival.firebasestorage.app',
      messagingSenderId: '998877',
      appId: '1:998877:web:xyz',
    });
  });

  it('returns null on invalid input', () => {
    expect(parseFirebaseConfigInput('hello world')).toBeNull();
  });
});
