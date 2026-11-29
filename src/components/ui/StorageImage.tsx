import React from 'react';
import { Image, ImageProps, View, StyleSheet } from 'react-native';
import { useResolvedStorageUrl } from '../../lib/storageUrls';

interface StorageImageProps extends Omit<ImageProps, 'source'> {
  uri?: string | null;
  fallbackUri?: string;
}

export const StorageImage: React.FC<StorageImageProps> = ({
  uri,
  fallbackUri,
  style,
  ...rest
}) => {
  const resolved = useResolvedStorageUrl(uri);
  const effectiveUri = resolved || fallbackUri || null;

  if (!effectiveUri) {
    return <View style={[styles.placeholder, style as any]} />;
  }

  return <Image source={{ uri: effectiveUri }} style={style} {...rest} />;
};

const styles = StyleSheet.create({
  placeholder: {
    backgroundColor: '#e5e7eb',
  },
});
