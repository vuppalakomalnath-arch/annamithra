import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { useResolvedStorageUrl } from '../../lib/storageUrls';

interface AvatarProps {
  url?: string | null;
  name?: string;
  size?: number;
}

export const Avatar: React.FC<AvatarProps> = ({ url, name = 'User', size = 44 }) => {
  const resolvedUrl = useResolvedStorageUrl(url);
  const getInitials = (text: string) => {
    const parts = text.trim().split(' ');
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return text.substring(0, 2).toUpperCase();
  };

  const containerStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
  };

  if (resolvedUrl) {
    return (
      <Image
        source={{ uri: resolvedUrl }}
        style={[styles.image, containerStyle]}
        resizeMode="cover"
      />
    );
  }

  return (
    <View style={[styles.placeholder, containerStyle]}>
      <Text style={[styles.initials, { fontSize: size * 0.4 }]}>
        {getInitials(name)}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  image: {
    backgroundColor: '#e5e7eb',
  },
  placeholder: {
    backgroundColor: '#dcfce7',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  initials: {
    fontWeight: '700',
    color: '#15803d',
  },
});
