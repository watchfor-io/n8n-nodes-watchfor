import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class WatchForApi implements ICredentialType {
	name = 'watchForApi';

	displayName = 'WatchFor API';

	icon: Icon = {
		light: 'file:../nodes/WatchFor/watchfor.svg',
		dark: 'file:../nodes/WatchFor/watchfor.dark.svg',
	};

	documentationUrl = 'https://watchfor.io/docs/api/authentication';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'wf_live_…',
			description:
				'Create a key in WatchFor under Settings → API keys (owners and admins). A read key can run the Get operations; create, update, delete, acknowledge, resolve and live diagnostics need a key with the write scope.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://watchfor.io/api/v1',
			description:
				'The WatchFor API address, ending in /api/v1. Keep the default unless you were given another https address.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl || "https://watchfor.io/api/v1"}}',
			url: '/me',
			method: 'GET',
		},
	};
}
