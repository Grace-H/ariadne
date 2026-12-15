import type { RpcErrorCode } from '@ariadne/contracts';
import { RpcError } from '../rpc.ts';

/** A request about runs that cannot be done, such as a missing run. */
export class RunError extends RpcError {
  constructor(message: string, code: RpcErrorCode = 'bad_request') {
    super(code, message);
  }
}
