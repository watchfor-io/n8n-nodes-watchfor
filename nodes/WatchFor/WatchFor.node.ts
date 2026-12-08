import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { handlers } from './actions';
import {
	accountFields,
	accountOperations,
	activityFields,
	activityOperations,
	locationFields,
	locationOperations,
	notificationFields,
	notificationOperations,
	onCallScheduleFields,
	onCallScheduleOperations,
	reportFields,
	reportOperations,
	thirdPartyServiceFields,
	thirdPartyServiceOperations,
	variableFields,
	variableOperations,
} from './descriptions/AccountDescription';
import { alertRuleFields, alertRuleOperations } from './descriptions/AlertRuleDescription';
import {
	contactFields,
	contactGroupFields,
	contactGroupOperations,
	contactOperations,
} from './descriptions/ContactDescription';
import { diagnosticFields, diagnosticOperations } from './descriptions/DiagnosticDescription';
import { hostFields, hostOperations } from './descriptions/HostDescription';
import { incidentFields, incidentOperations } from './descriptions/IncidentDescription';
import {
	maintenanceWindowFields,
	maintenanceWindowOperations,
} from './descriptions/MaintenanceWindowDescription';
import { monitorFields, monitorOperations } from './descriptions/MonitorDescription';
import {
	announcementFields,
	announcementOperations,
	statusPageComponentFields,
	statusPageComponentOperations,
	statusPageFields,
	statusPageOperations,
} from './descriptions/StatusPageDescription';
import { listSearch, loadOptions, resourceMapping } from './methods';

export class WatchFor implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'WatchFor',
		name: 'watchFor',
		icon: { light: 'file:watchfor.svg', dark: 'file:watchfor.dark.svg' },
		group: ['output'],
		// Version 2 moved optional parameters into Options / Additional Fields / Filters collections
		// and made Create monitor's Target required (hidden for Heartbeat). Saved version 1 workflows
		// keep their layout; see QUALITY.md §5.
		version: [1, 2],
		defaultVersion: 2,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Uptime and infrastructure monitoring: manage monitors, incidents, alert rules, live diagnostics, maintenance windows, status pages and hosts in WatchFor',
		defaults: {
			name: 'WatchFor',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'watchForApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Activity', value: 'activity' },
					{ name: 'Alert Rule', value: 'alertRule' },
					{ name: 'Announcement', value: 'announcement' },
					{ name: 'Contact', value: 'contact' },
					{ name: 'Contact Group', value: 'contactGroup' },
					{ name: 'Diagnostic', value: 'diagnostic' },
					{ name: 'Host', value: 'host' },
					{ name: 'Incident', value: 'incident' },
					{ name: 'Location', value: 'location' },
					{ name: 'Maintenance Window', value: 'maintenanceWindow' },
					{ name: 'Monitor', value: 'monitor' },
					{ name: 'Notification', value: 'notification' },
					{ name: 'On-Call Schedule', value: 'onCallSchedule' },
					{ name: 'Report', value: 'report' },
					{ name: 'Status Page', value: 'statusPage' },
					{ name: 'Status Page Component', value: 'statusPageComponent' },
					{ name: 'Third-Party Service', value: 'thirdPartyService' },
					{ name: 'Variable', value: 'variable' },
				],
				default: 'monitor',
			},
			...accountOperations,
			...accountFields,
			...activityOperations,
			...activityFields,
			...alertRuleOperations,
			...alertRuleFields,
			...announcementOperations,
			...announcementFields,
			...contactOperations,
			...contactFields,
			...contactGroupOperations,
			...contactGroupFields,
			...diagnosticOperations,
			...diagnosticFields,
			...hostOperations,
			...hostFields,
			...incidentOperations,
			...incidentFields,
			...locationOperations,
			...locationFields,
			...maintenanceWindowOperations,
			...maintenanceWindowFields,
			...monitorOperations,
			...monitorFields,
			...notificationOperations,
			...notificationFields,
			...onCallScheduleOperations,
			...onCallScheduleFields,
			...reportOperations,
			...reportFields,
			...statusPageOperations,
			...statusPageFields,
			...statusPageComponentOperations,
			...statusPageComponentFields,
			...thirdPartyServiceOperations,
			...thirdPartyServiceFields,
			...variableOperations,
			...variableFields,
		],
	};

	methods = {
		loadOptions,
		listSearch,
		resourceMapping,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const handler = handlers[resource]?.[operation];
				if (!handler) {
					throw new NodeOperationError(
						this.getNode(),
						`The operation "${operation}" is not supported for "${resource}"`,
						{ itemIndex: i },
					);
				}

				const result = await handler.call(this, i);
				const rows = Array.isArray(result) ? result : [result];
				for (const row of rows) {
					returnData.push({
						json: (row ?? {}) as IDataObject,
						pairedItem: { item: i },
					});
				}
			} catch (error) {
				if (this.continueOnFail()) {
					const description =
						error instanceof NodeApiError || error instanceof NodeOperationError
							? error.description
							: undefined;
					returnData.push({
						json: {
							error: (error as Error).message,
							...(description ? { description } : {}),
						},
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeApiError) {
					// Re-wrapping returns the original error with its HTTP code and hint intact.
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
