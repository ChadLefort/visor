const DEVELOPER_ID = /^Developer ID Application: .+ \(([A-Z0-9]{10})\)$/;

export const developerIdentity = (output: string) => {
  const names = [...new Set([...output.matchAll(/"([^"]+)"/g)].map((match) => match[1]))];
  const [identity, ...others] = names;
  const team = identity && others.length === 0 ? DEVELOPER_ID.exec(identity)?.[1] : undefined;

  if (!identity || !team) {
    throw new Error(
      `The .p12 must hold exactly one Developer ID Application identity. It holds: ${names.join(', ') || 'none'}.`,
    );
  }

  return { identity, team };
};
