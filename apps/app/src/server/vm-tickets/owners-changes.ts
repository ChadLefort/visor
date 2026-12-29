import { apiPath } from '@visor/shared/api/api-paths';
import {
  ApproveInputSchema,
  ConversationMessageSchema,
  ModeInputSchema,
  RestoredMessageSchema,
} from '@visor/shared/chats/conversation';
import { agentToken, messageIntent } from '@visor/shared/composer/mentions';
import { MAX_IMAGE_BODY_BYTES } from '@visor/shared/images/attachments';
import { RequestError } from '@visor/shared/responses';
import { workflowChoices } from '@visor/shared/workflow/workflow-config';
import type { WorkflowSettings } from '@visor/shared/workflow/workflow-config';

import { readBody } from '~/lib/http/response.server';
import { isSentNow } from '~/server/workflow/send-now';

import type { TicketGrant } from './grants';
import { knownStage } from './shown';

type Change = (grant: TicketGrant, passed?: { answer: unknown }) => void;

type Known = { grant: TicketGrant; settings: WorkflowSettings };

const refused = (why: string) => new RequestError('invalid-request', why);

const approval = (body: unknown, { grant: { workflow }, settings }: Known): Change | undefined => {
  const stage = ApproveInputSchema.safeParse(body).data?.stage;

  if (stage === undefined) return undefined;

  if (!knownStage(settings, workflow, stage)) {
    throw refused(`Your workflow has no stage called ${stage}, so it can’t be approved.`);
  }

  return (grant) => {
    grant.approved = stage;
  };
};

const modeChange = (body: unknown): Change | undefined => {
  const mode = ModeInputSchema.safeParse(body).data?.mode;

  return (
    mode &&
    ((grant) => {
      grant.mode = mode;
    })
  );
};

const AGENT = agentToken({ id: '' });

const message = (body: unknown, { grant: { pushHold }, settings }: Known): Change | undefined => {
  const sent = ConversationMessageSchema.safeParse(body).data;

  if (!sent) return undefined;

  const workflows = workflowChoices(settings);

  if (messageIntent(sent.content, { instances: [], models: [], workflows }).workflow) {
    throw refused('A ticket in a VM keeps the workflow it started with.');
  }

  if (!pushHold) return undefined;

  if (
    sent.readMentions &&
    sent.content.split('\n').some((line) => line.trimStart().startsWith(AGENT))
  ) {
    return undefined;
  }

  return (grant, passed) => {
    if (!passed || grant.pushHold?.since !== pushHold.since) return;

    grant.releasedHold = { ...pushHold, requestId: sent.requestId };
    delete grant.pushHold;
  };
};

const withdrawal = (): Change => (grant, passed) => {
  if (!grant.releasedHold) return;

  const { requestId, ...hold } = grant.releasedHold;
  const withdrawn = RestoredMessageSchema.safeParse(passed?.answer).data?.requestId;

  if (withdrawn && withdrawn !== requestId && !isSentNow(withdrawn)) return;

  grant.pushHold = hold;
  delete grant.releasedHold;
};

export const ownersChange = async (request: Request, key: string, known: Known) => {
  if (request.method !== 'POST') return undefined;

  const reads = new Map<string, (body: unknown, known: Known) => Change | undefined>([
    [apiPath('approveStage', { key }), approval],
    [apiPath('chatMode', { key }), modeChange],
    [apiPath('sendMessage', { key }), message],
    [apiPath('withdrawMessage', { key }), withdrawal],
    [apiPath('stopChat', { key }), withdrawal],
  ]).get(new URL(request.url).pathname);

  return reads?.(await readBody(request.clone(), MAX_IMAGE_BODY_BYTES), known);
};
