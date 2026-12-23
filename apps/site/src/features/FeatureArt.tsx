const CHATS = ['Chamber board', 'Tidy old worktrees', 'Update the footer'];

export const TerminalArt = () => (
  <div className="art art-terminal">
    <p className="art-prompt">
      <b>❯</b> visor chat
    </p>
    <div className="art-columns">
      <div>
        <b>Working</b>
        <span>Faster usage query</span>
        <b>test-chambers</b>
        {CHATS.map((chat, index) => (
          <span key={chat} className={index === 0 ? 'art-on' : ''}>
            {chat}
          </span>
        ))}
      </div>
      <div>
        <b className="art-you">Chell</b>
        <span>Give every chamber a status badge.</span>
        <b>Visor</b>
        <span>All 19 have one now, in teal like the rest.</span>
        <span className="art-quiet">Edit styles/site.css +9 -2</span>
        <span className="art-quiet">bun test 44 passed</span>
        <p className="art-input">
          Commit it
          <i className="type-cursor" />
        </p>
      </div>
    </div>
    <p className="art-status">
      <b>Opus 5.6</b> high <span>test-chambers</span>
    </p>
  </div>
);
