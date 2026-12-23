import { error, json, type RequestEvent } from '@sveltejs/kit';
import { fromJson, toJson, type DescMessage, type MessageShape } from '@bufbuild/protobuf';
import { refusalOf, toHttpError } from '@hom3lab/tenant-kit-server';
import { TrackstandService } from '../gen/trackstand/v1/trackstand_pb.js';
import { server } from './api.js';

const NO_STORE = { 'cache-control': 'no-store' };

/** The tenant's service as the signed-in person: the clients the kit's `forRequest` hands the (app) pages. */
export const rides = (event: RequestEvent) => server().api.forRequest(event).service(TrackstandService);

// The API's ride id pattern: anything else cannot be a ride, and is not asked about.
const RIDE_ID = /^[A-Za-z0-9_-]{22,64}$/;

/** The id of a ride page's path; a 404 for what cannot be one. */
export function rideId(id: string): string {
	if (!RIDE_ID.test(id)) error(404, 'That no longer exists');
	return id;
}

/** An answer carrying a protobuf message as JSON with its proto field names; never cached. */
export function messageJson<D extends DescMessage>(schema: D, message: MessageShape<D>): Response {
	return json(toJson(schema, message, { useProtoFieldName: true }), { headers: NO_STORE });
}

/** The empty success of a POST. */
export const noContent = () => new Response(null, { status: 204, headers: NO_STORE });

/**
 * The request body as protobuf JSON of `schema`; a body that is not JSON, or has a field the schema lacks, is a 400.
 * Nothing of the body goes into the error or a log: a share token may travel in it.
 */
export async function readMessage<D extends DescMessage>(event: RequestEvent, schema: D): Promise<MessageShape<D>> {
	try {
		return fromJson(schema, JSON.parse(await event.request.text()));
	} catch {
		error(400, 'The request is not valid');
	}
}

/** Runs `call`; a failure answers as the kit's `toHttpError` words it, as JSON `{message}` and, on a 409, the API's name for the refusal; never cached. */
export async function answer(call: () => Promise<Response>): Promise<Response> {
	try {
		return await call();
	} catch (err) {
		const failure = toHttpError(err);
		const name = failure.status === 409 ? refusalOf(err)?.name : undefined;
		return json({ message: failure.body.message, ...(name && { name }) }, { status: failure.status, headers: NO_STORE });
	}
}
