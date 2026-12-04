import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { MobileCard, PrimaryButton, ScreenScroll } from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function CoordinatorNotifyScreen() {
  const [selectedBatchId, setSelectedBatchId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [info, setInfo] = useState<string | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['mobile-coord-batches'],
    queryFn: () => mobileApiClient.listBatches('coordinator', { page: 1, limit: 50 }),
  });

  const activeBatchId = selectedBatchId ?? batchesQuery.data?.data[0]?.id ?? null;

  const sendMutation = useMutation({
    mutationFn: () =>
      mobileApiClient.sendBatchNotification('coordinator', {
        batchId: activeBatchId!,
        title,
        message,
      }),
    onSuccess: (res) => {
      setInfo(`Sent to ${res.data.recipientCount} students.`);
      setTitle('');
      setMessage('');
    },
  });

  return (
    <ScreenScroll>
      <MobileCard title="Send Batch Notification">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {batchesQuery.data?.data.map((b) => (
            <PrimaryButton
              key={b.id}
              label={b.name}
              variant={activeBatchId === b.id ? 'primary' : 'secondary'}
              onPress={() => setSelectedBatchId(b.id)}
            />
          ))}
        </View>
        <TextInput style={styles.input} placeholder="Title" value={title} onChangeText={setTitle} />
        <TextInput
          style={[styles.input, { minHeight: 90 }]}
          multiline
          placeholder="Message"
          value={message}
          onChangeText={setMessage}
        />
        <PrimaryButton
          label={sendMutation.isPending ? 'Sending...' : 'Send Notification'}
          disabled={!activeBatchId || !title || !message}
          onPress={() => sendMutation.mutate()}
        />
        {info && <Text style={{ color: '#047857' }}>{info}</Text>}
      </MobileCard>
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#fff',
  },
});
